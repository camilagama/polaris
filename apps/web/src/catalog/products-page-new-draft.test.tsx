// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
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

const NEW_BUTTON = { name: "Novo produto" };
const NEW_DIALOG = { name: "Novo produto" };
const NAME_FIELD = /Nome do produto/;
const PRICE_FIELD = /Preço de tabela/;
const QUANTITY_FIELD = /Quantos você tem agora/;
const COST_FIELD = /Custo de cada unidade/;
const DESCRIPTION_FIELD = /Descrição/;
const MORE_DETAILS = /Mais detalhes/;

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

const field = (name: RegExp) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;
const searchBox = () =>
  screen.getByRole("searchbox", { name: "Buscar produto" }) as HTMLInputElement;

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await gone();
}

async function openNew(user: User) {
  await user.click(await screen.findByRole("button", NEW_BUTTON));
  await screen.findByRole("dialog", NEW_DIALOG);
}

async function openEdit(user: User, name: string) {
  await user.click(
    await screen.findByRole("button", { name: `Editar ${name}` })
  );
  await screen.findByRole("dialog", { name });
}

async function openVariants(user: User, name: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Variantes" }));
  return screen.findByRole("checkbox", { name: "Cor" });
}

async function fillNew(user: User) {
  await openNew(user);
  await user.type(field(NAME_FIELD), "Caneca");
  await user.type(field(PRICE_FIELD), "49,90");
  await user.type(field(QUANTITY_FIELD), "10");
  await user.type(field(COST_FIELD), "20,00");
  await user.click(screen.getByRole("button", { name: MORE_DETAILS }));
  await user.type(field(DESCRIPTION_FIELD), "Louça");
}

function expectFilledNew() {
  expect(field(NAME_FIELD).value).toBe("Caneca");
  expect(field(PRICE_FIELD).value).toBe("49,90");
  expect(field(QUANTITY_FIELD).value).toBe("10");
  expect(field(COST_FIELD).value).toBe("20,00");
  expect(field(DESCRIPTION_FIELD).value).toBe("Louça");
}

async function rename(user: User, name: string) {
  await user.clear(field(NAME_FIELD));
  await user.type(field(NAME_FIELD), name);
}

const submitNew = (user: User) =>
  user.click(screen.getByRole("button", { name: "Cadastrar produto" }));

async function cancel(user: User) {
  await user.click(screen.getByRole("button", { name: "Cancelar" }));
  await gone();
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products: status === "active" ? [jacket, shirt] : [],
    })
  );
  api.create.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve(product(3, name.trim()))
  );
  api.update.mockImplementation(({ name }: { name: string }) =>
    Promise.resolve({
      changed: true,
      product: { ...jacket, name, version: 2 },
    })
  );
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

describe("Produtos: abrir um produto não apaga o produto novo", () => {
  it("digitar no novo, Esc, abrir outro produto, fechar, 'Novo produto': tudo volta", async () => {
    const { user } = renderPage();
    await fillNew(user);
    await pressEscape(user);

    await openEdit(user, "Jaqueta");
    expect(field(NAME_FIELD).value).toBe("Jaqueta");
    await pressEscape(user);
    await openNew(user);

    expectFilledNew();
  });

  it("outro produto aberto em Variantes pelo menu e com a edição salva: o novo volta", async () => {
    const { user } = renderPage();
    await fillNew(user);
    await pressEscape(user);

    await openVariants(user, "Jaqueta");
    await user.click(screen.getByRole("tab", { name: "Dados" }));
    await rename(user, "Casaco");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await gone();
    await screen.findByText("Produto “Casaco” atualizado.");
    await openNew(user);

    expectFilledNew();
  });

  it("envio sem resposta, outro produto no meio: cadastrar de novo repete o mesmo pedido", async () => {
    api.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { user } = renderPage();
    await fillNew(user);
    await submitNew(user);
    await screen.findByRole("alert");
    await pressEscape(user);

    await openEdit(user, "Jaqueta");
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

  it("depois de olhar outro produto, a proteção de saída conta o novo, e sair da tela e voltar o traz", async () => {
    api.create.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const first = renderPage();
    await fillNew(first.user);
    await submitNew(first.user);
    await screen.findByRole("alert");
    await pressEscape(first.user);
    await openEdit(first.user, "Jaqueta");
    await pressEscape(first.user);
    expect(hasUnsentWork()).toBe(true);
    leaveForReturn();
    first.unmount();
    expect(keptCount()).toBe(1);

    const { user } = renderPage();
    await openNew(user);
    expectFilledNew();
    await submitNew(user);
    await gone();

    expect(api.create.mock.calls[1]?.[0]).toEqual(
      api.create.mock.calls[0]?.[0]
    );
  });

  it("'Cancelar' no novo descarta, e um produto aberto depois não o traz", async () => {
    const { user } = renderPage();
    await fillNew(user);
    await cancel(user);
    expect(hasUnsentWork()).toBe(false);

    await openNew(user);

    expect(field(NAME_FIELD).value).toBe("");
    expect(field(PRICE_FIELD).value).toBe("");
  });

  it("'Cancelar' numa edição não mexe no novo", async () => {
    const { user } = renderPage();
    await fillNew(user);
    await pressEscape(user);

    await openEdit(user, "Jaqueta");
    await rename(user, "Casaco");
    await cancel(user);
    expect(hasUnsentWork()).toBe(true);
    await openNew(user);

    expectFilledNew();
  });

  it("o cadastro feito descarta o novo", async () => {
    const { user } = renderPage();
    await openNew(user);
    await user.type(field(NAME_FIELD), "Caneca");
    await submitNew(user);
    await gone();

    await openNew(user);

    expect(field(NAME_FIELD).value).toBe("");
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(false);
  });

  it("formulário novo aberto sem digitar nada não vira rascunho", async () => {
    const { user } = renderPage();
    await openNew(user);
    await pressEscape(user);
    await openEdit(user, "Jaqueta");
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(false);

    await openNew(user);

    expect(field(NAME_FIELD).value).toBe("");
  });
});

describe("Produtos: a edição tem uma vaga só, separada da do novo", () => {
  it("abrir 'Novo produto' não descarta os Dados digitados na edição", async () => {
    const { user } = renderPage();
    await openEdit(user, "Jaqueta");
    await rename(user, "Casaco");
    await pressEscape(user);

    await openNew(user);
    expect(field(NAME_FIELD).value).toBe("");
    await user.type(field(NAME_FIELD), "Caneca");
    await cancel(user);
    expect(hasUnsentWork()).toBe(true);
    await openEdit(user, "Jaqueta");

    expect(field(NAME_FIELD).value).toBe("Casaco");
  });

  it("cadastrar o novo não descarta os Dados digitados na edição", async () => {
    const { user } = renderPage();
    await openEdit(user, "Jaqueta");
    await rename(user, "Casaco");
    await pressEscape(user);

    await openNew(user);
    await user.type(field(NAME_FIELD), "Caneca");
    await submitNew(user);
    await gone();
    expect(hasUnsentWork()).toBe(true);
    await openEdit(user, "Jaqueta");

    expect(field(NAME_FIELD).value).toBe("Casaco");
  });

  it("abrir 'Novo produto' e cancelar não descarta o marcado em Variantes", async () => {
    const { user } = renderPage();
    await user.click(await openVariants(user, "Jaqueta"));
    await pressEscape(user);

    await openNew(user);
    await cancel(user);
    const box = await openVariants(user, "Jaqueta");

    expect(box.getAttribute("aria-checked")).toBe("true");
  });

  it("abrir a edição de outro produto descarta a anterior, como hoje, e não o novo", async () => {
    const { user } = renderPage();
    await openEdit(user, "Jaqueta");
    await rename(user, "Casaco");
    await pressEscape(user);
    await openNew(user);
    await user.type(field(NAME_FIELD), "Caneca");
    await pressEscape(user);

    await openEdit(user, "Camisa");
    await pressEscape(user);
    await openEdit(user, "Jaqueta");
    expect(field(NAME_FIELD).value).toBe("Jaqueta");
    await pressEscape(user);
    await openNew(user);

    expect(field(NAME_FIELD).value).toBe("Caneca");
  });

  it("trocar de aba descarta a edição guardada da outra lista, e não o novo", async () => {
    const { user } = renderPage();
    await openEdit(user, "Jaqueta");
    await rename(user, "Casaco");
    await pressEscape(user);
    await openNew(user);
    await user.type(field(NAME_FIELD), "Caneca");
    await pressEscape(user);

    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await user.click(screen.getByRole("tab", { name: "Ativos" }));
    await openEdit(user, "Jaqueta");
    expect(field(NAME_FIELD).value).toBe("Jaqueta");
    await pressEscape(user);
    await openNew(user);

    expect(field(NAME_FIELD).value).toBe("Caneca");
  });
});

describe("Produtos: as duas vagas na volta e o produto que saiu da lista", () => {
  it("sair para outra tela e voltar traz a edição guardada e o novo", async () => {
    const first = renderPage();
    await openEdit(first.user, "Jaqueta");
    await rename(first.user, "Casaco");
    await pressEscape(first.user);
    await openNew(first.user);
    await first.user.type(field(NAME_FIELD), "Caneca");
    await pressEscape(first.user);
    leaveForReturn();
    first.unmount();

    const { user } = renderPage();
    await openEdit(user, "Jaqueta");
    expect(field(NAME_FIELD).value).toBe("Casaco");
    await pressEscape(user);
    await openNew(user);

    expect(field(NAME_FIELD).value).toBe("Caneca");
  });

  it("saiu da lista sem nada digitado: ao voltar, o produto abre como a lista o tem agora", async () => {
    let listed = [jacket, shirt];
    api.list.mockImplementation(() => Promise.resolve({ products: listed }));
    api.update.mockImplementation(() => {
      // the reread after the failed send no longer brings the product: archived on another device
      listed = [shirt];
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    api.archive.mockImplementation(() => {
      listed = [{ ...jacket, name: "Parka", version: 3 }];
      return Promise.resolve({
        changed: true,
        product: { ...shirt, status: "archived", version: 2 },
      });
    });
    const { user } = renderPage();
    await openEdit(user, "Jaqueta");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await gone();
    await openNew(user);
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(false);
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Camisa" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    await openEdit(user, "Parka");

    expect(field(NAME_FIELD).value).toBe("Parka");
  });
});

describe("Produtos: o nome da busca só é da pessoa quando o envio sai", () => {
  it("preço inválido, enviar, apagar o preço e Esc não guarda o nome da busca", async () => {
    const { user } = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await user.type(searchBox(), "Ana");
    await user.click(
      await screen.findByRole("button", { name: "Cadastrar produto" })
    );
    await screen.findByRole("dialog", NEW_DIALOG);
    await user.type(field(PRICE_FIELD), "abc");
    await submitNew(user);
    await screen.findByText("Informe um valor em reais, como 59,90.");
    await user.clear(field(PRICE_FIELD));
    await pressEscape(user);
    expect(api.create).not.toHaveBeenCalled();
    expect(hasUnsentWork()).toBe(false);

    await openNew(user);

    expect(field(NAME_FIELD).value).toBe("");
  });
});
