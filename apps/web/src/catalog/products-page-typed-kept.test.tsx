// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  getVariants: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: api,
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { keptCount, leaveForReturn } from "../lib/kept-for-return";
import { hasUnsentWork } from "../lib/unsent-work";
import { ProductsPage } from "./products-page";

const ORGANIZATION = {
  id: "org_1",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const product = (
  n: number,
  name: string,
  status: "active" | "archived" = "active"
): ProductReadModel => ({
  archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000002${n}`,
  name,
  organizationId: ORGANIZATION.id,
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const jacket = product(1, "Jaqueta");
const shirt = product(2, "Camisa");
const boot = product(4, "Bota", "archived");
const cap = product(5, "Boné", "archived");

const NAME_FIELD = /Nome do produto/;
const PRICE_FIELD = /Preço de tabela/;
const DELETE_NAME_FIELD = /Digite o nome do produto/;

let catalog: ProductReadModel[] = [];

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  const view = render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
  return { ...view, user: userEvent.setup() };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function listOf(status: string): ProductReadModel[] {
  return status === "all"
    ? catalog
    : catalog.filter((item) => item.status === status);
}

/** The address names a product whose read waits until the test answers it. */
function linkTo(target: ProductReadModel) {
  window.history.replaceState(null, "", `/products?produto=${target.id}`);
  const read = deferred<void>();
  api.list.mockImplementation(({ status }: { status: string }) =>
    status === "all"
      ? read.promise.then(() => ({ products: listOf("all") }))
      : Promise.resolve({ products: listOf(status) })
  );
  return () => act(async () => read.resolve());
}

const field = (name: RegExp) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await gone();
}

async function openNew(user: User) {
  await user.click(await screen.findByRole("button", { name: "Novo produto" }));
  await screen.findByRole("dialog", { name: "Novo produto" });
}

async function fillNew(user: User) {
  await openNew(user);
  await user.type(field(NAME_FIELD), "Caneca");
  await user.type(field(PRICE_FIELD), "49,90");
}

function expectFilledNew() {
  expect(field(NAME_FIELD).value).toBe("Caneca");
  expect(field(PRICE_FIELD).value).toBe("49,90");
}

const submitNew = (user: User) =>
  user.click(screen.getByRole("button", { name: "Cadastrar produto" }));

async function openEdit(user: User, name: string) {
  await user.click(
    await screen.findByRole("button", { name: `Editar ${name}` })
  );
  await screen.findByRole("dialog", { name });
}

async function rename(user: User, name: string) {
  await user.clear(field(NAME_FIELD));
  await user.type(field(NAME_FIELD), name);
}

async function openMenu(user: User, name: string, item: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

const showArchived = (user: User) =>
  user.click(screen.getByRole("tab", { name: "Arquivados" }));

async function deleteProduct(user: User, name: string) {
  await openMenu(user, name, "Excluir…");
  await user.type(
    await screen.findByRole("textbox", { name: DELETE_NAME_FIELD }),
    name
  );
  await user.click(screen.getByRole("button", { name: "Excluir produto" }));
  await gone();
  await screen.findByText(`Produto “${name}” excluído.`);
}

/** "Conhecer o Pro" and "voltar": the page leaves the tree and comes back with what it kept. */
function goAndReturn(view: ReturnType<typeof renderPage>) {
  leaveForReturn();
  view.unmount();
  return renderPage();
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/products");
  catalog = [jacket, shirt, boot, cap];
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({ products: listOf(status) })
  );
  api.create.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve(product(3, name.trim()))
  );
  api.delete.mockImplementation(({ id }: { id: string }) => {
    const found = catalog.find((item) => item.id === id);
    catalog = catalog.filter((item) => item.id !== id);
    return Promise.resolve({
      changed: true,
      product: { ...found, status: "deleted", version: 2 },
    });
  });
  api.getVariants.mockResolvedValue({
    configured: false,
    options: [],
    productId: jacket.id,
    productVersion: 1,
    variants: [
      {
        id: "v0",
        isDefault: true,
        listPrice: null,
        position: null,
        sku: null,
        values: [],
        version: 1,
      },
    ],
  });
});

afterEach(cleanup);

describe("Produtos: o ?produto= que chega com o produto novo preenchido", () => {
  it("guarda o novo, e 'Novo produto' o traz de volta", async () => {
    const answer = linkTo(jacket);
    const { user } = renderPage();
    await fillNew(user);

    await answer();
    await screen.findByRole("dialog", { name: "Jaqueta" });
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(true);
    await openNew(user);

    expectFilledNew();
  });

  it("depois de um envio sem resposta, o reenvio repete o mesmo pedido", async () => {
    api.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const answer = linkTo(jacket);
    const { user } = renderPage();
    await fillNew(user);
    await submitNew(user);
    await screen.findByRole("alert");

    await answer();
    await screen.findByRole("dialog", { name: "Jaqueta" });
    await pressEscape(user);
    await openNew(user);
    expectFilledNew();
    await submitNew(user);
    await gone();

    expect(api.create).toHaveBeenCalledTimes(2);
    expect(api.create.mock.calls[1]?.[0]).toEqual(
      api.create.mock.calls[0]?.[0]
    );
  });

  it("com o envio a caminho, o formulário não é trocado; se falhar, o reenvio repete o pedido", async () => {
    const send = deferred<never>();
    api.create.mockReturnValueOnce(send.promise);
    const answer = linkTo(jacket);
    const { user } = renderPage();
    await fillNew(user);
    await submitNew(user);

    await answer();
    expect(screen.queryByRole("dialog", { name: "Jaqueta" })).toBeNull();
    await act(async () => send.reject(new TypeError("Failed to fetch")));
    await screen.findByRole("alert");
    expectFilledNew();
    await submitNew(user);
    await gone();

    expect(api.create.mock.calls[1]?.[0]).toEqual(
      api.create.mock.calls[0]?.[0]
    );
  });
});

describe("Produtos: o ?produto= que chega com a edição sendo salva", () => {
  it("não troca o formulário; se o envio falhar, o digitado continua", async () => {
    const send = deferred<never>();
    api.update.mockReturnValueOnce(send.promise);
    const answer = linkTo(shirt);
    const { user } = renderPage();
    await openEdit(user, "Jaqueta");
    await rename(user, "Casaco");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await answer();
    expect(screen.queryByRole("dialog", { name: "Camisa" })).toBeNull();
    await act(async () => send.reject(new TypeError("Failed to fetch")));
    await screen.findByRole("alert");

    expect(field(NAME_FIELD).value).toBe("Casaco");
  });
});

describe("Produtos: o ?produto= que troca o formulário antes de a lista dele chegar", () => {
  it("produto arquivado no endereço: abre, e o novo volta", async () => {
    const answer = linkTo(boot);
    const { user } = renderPage();
    await fillNew(user);

    await answer();
    await screen.findByRole("dialog", { name: "Bota" });
    await pressEscape(user);
    await user.click(screen.getByRole("tab", { name: "Ativos" }));
    await openNew(user);

    expectFilledNew();
  });

  it("lista ainda carregando quando o endereço responde: o produto abre depois, e o novo volta", async () => {
    window.history.replaceState(null, "", `/products?produto=${jacket.id}`);
    const link = deferred<void>();
    const list = deferred<void>();
    api.list.mockImplementation(({ status }: { status: string }) =>
      (status === "all" ? link : list).promise.then(() => ({
        products: listOf(status),
      }))
    );
    const { user } = renderPage();
    await fillNew(user);

    await act(async () => link.resolve());
    await act(async () => list.resolve());
    await screen.findByRole("dialog", { name: "Jaqueta" });
    await pressEscape(user);
    await openNew(user);

    expectFilledNew();
  });
});

describe("Produtos: excluir um produto limpa só a edição dele", () => {
  it("os Dados guardados do excluído deixam de contar", async () => {
    const { user } = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await showArchived(user);
    await openEdit(user, "Bota");
    await rename(user, "Coturno");
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(true);

    await deleteProduct(user, "Bota");

    await waitFor(() => expect(hasUnsentWork()).toBe(false));
  });

  it("os Dados e as Variantes do excluído não ficam para a volta", async () => {
    const view = renderPage();
    const { user } = view;
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await showArchived(user);
    await openMenu(user, "Bota", "Variantes");
    await user.click(await screen.findByRole("checkbox", { name: "Cor" }));
    await user.click(screen.getByRole("tab", { name: "Dados" }));
    await rename(user, "Coturno");
    await pressEscape(user);

    await deleteProduct(user, "Bota");
    leaveForReturn();
    view.unmount();

    expect(keptCount()).toBe(0);
  });

  it("a edição guardada de outro produto continua", async () => {
    const { user } = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await showArchived(user);
    await openEdit(user, "Bota");
    await rename(user, "Coturno");
    await pressEscape(user);

    await deleteProduct(user, "Boné");
    expect(hasUnsentWork()).toBe(true);
    await openEdit(user, "Bota");

    expect(field(NAME_FIELD).value).toBe("Coturno");
  });
});

describe("Produtos: na volta do 'Conhecer o Pro', a aba da edição guardada a mantém", () => {
  it("a edição de um arquivado continua ao ir a Arquivados e excluir outro", async () => {
    const first = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await showArchived(first.user);
    await openEdit(first.user, "Bota");
    await rename(first.user, "Coturno");
    await pressEscape(first.user);

    const { user } = goAndReturn(first);
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await showArchived(user);
    await deleteProduct(user, "Boné");
    expect(hasUnsentWork()).toBe(true);
    await openEdit(user, "Bota");

    expect(field(NAME_FIELD).value).toBe("Coturno");
  });

  it("as Variantes digitadas num arquivado continuam ao ir a Arquivados", async () => {
    const first = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await showArchived(first.user);
    await openMenu(first.user, "Bota", "Variantes");
    await first.user.click(
      await screen.findByRole("checkbox", { name: "Cor" })
    );
    await pressEscape(first.user);

    const { user } = goAndReturn(first);
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await showArchived(user);
    await openMenu(user, "Bota", "Variantes");
    const box = await screen.findByRole("checkbox", { name: "Cor" });

    expect(box.getAttribute("aria-checked")).toBe("true");
  });
});

describe("Produtos: variantes de um produto que saiu da lista", () => {
  it("com os Dados intocados, continuam contando na volta do 'Conhecer o Pro'", async () => {
    api.update.mockImplementation(() => {
      // the reread after the failed send no longer brings the product: archived on another device
      catalog = [shirt, boot, cap];
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    const first = renderPage();
    await openMenu(first.user, "Jaqueta", "Variantes");
    await first.user.click(
      await screen.findByRole("checkbox", { name: "Cor" })
    );
    await first.user.click(screen.getByRole("tab", { name: "Dados" }));
    await first.user.click(
      screen.getByRole("button", { name: "Salvar alterações" })
    );
    await gone();
    expect(hasUnsentWork()).toBe(true);

    goAndReturn(first);
    await screen.findByRole("button", { name: "Editar Camisa" });

    expect(hasUnsentWork()).toBe(true);
  });
});
