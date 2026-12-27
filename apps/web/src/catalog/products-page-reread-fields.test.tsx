// @vitest-environment happy-dom
import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const archive = vi.fn();
const categoryList = vi.fn();
const getVariants = vi.fn();
const productList = vi.fn();
const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => categoryList() },
    product: {
      archive: (input: unknown) => archive(input),
      getVariants: () => getVariants(),
      list: (input: unknown) => productList(input),
      update: (input: unknown) => update(input),
    },
  },
}));

// the reread of a product is tried once: a read that fails fails at once
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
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
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const NAME_FIELD = /Nome do produto/;
const DESCRIPTION_FIELD = /Descrição/;
const CATEGORY_FIELD = /Categoria/;
const MORE_DETAILS = /Mais detalhes/;
const CHANGED =
  "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente.";

const category = (n: number, name: string): CategoryReadModel => ({
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: `0199c2d0-0000-7000-8000-00000000003${n}`,
  name,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
});

const coats = category(1, "Casacos");
const winter = category(2, "Inverno");

const product = (n: number, name: string): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000002${n}`,
  name,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

let server = product(1, "Jaqueta");
const shirt = product(2, "Camisa");

const conflict = () =>
  Object.assign(new Error("CONFLICT"), {
    code: "CONFLICT",
    data: { reason: "product_version_conflict" },
    defined: true,
  });

function otherDevice(change: Partial<ProductReadModel> = {}): void {
  server = { ...server, ...change, version: server.version + 1 };
}

interface UpdateInput {
  categoryId: string | null;
  description: string | null;
  expectedVersion: number;
  name: string;
}

const writeData = ({
  categoryId,
  description,
  expectedVersion,
  name,
}: UpdateInput) =>
  new Promise((resolve) => {
    if (expectedVersion !== server.version) {
      throw conflict();
    }
    otherDevice({ categoryId, description, name: name.trim() });
    resolve({ changed: true, product: server });
  });

type User = ReturnType<typeof userEvent.setup>;

function renderPage(): User {
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

async function openProduct(user: User, name = "Jaqueta") {
  await user.click(
    await screen.findByRole("button", { name: `Editar ${name}` })
  );
  await screen.findByRole("dialog");
}

async function showDetails(user: User) {
  const details = screen.getByRole("button", { name: MORE_DETAILS });
  if (details.getAttribute("aria-expanded") !== "true") {
    await user.click(details);
  }
}

const nameField = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD });
const descriptionField = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", { name: DESCRIPTION_FIELD });
const categoryField = () =>
  screen.getByRole("combobox", { name: CATEGORY_FIELD });

async function retype(user: User, field: HTMLElement, text: string) {
  await user.clear(field);
  await user.type(field, text);
}

async function typeDescription(user: User, text: string) {
  await showDetails(user);
  await retype(user, descriptionField(), text);
}

async function save(user: User) {
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

/** Saves and waits for what a refusal says, after the product was read again. */
async function saveAndBeTold(user: User) {
  const before = update.mock.calls.length;
  await save(user);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(before + 1));
  await screen.findByRole("button", { name: "Salvar alterações" });
  await screen.findByText(CHANGED);
}

async function saveAndClose(user: User) {
  await save(user);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

const sent = (call: number) => update.mock.calls[call]?.[0] as UpdateInput;

async function closeByEsc(user: User) {
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

/** Reads the list again with the dialog closed: an action on another product. */
async function rereadByArchivingTheShirt(user: User) {
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Camisa" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  server = product(1, "Jaqueta");
  categoryList.mockResolvedValue({ categories: [coats, winter] });
  productList.mockImplementation(async () => ({ products: [server, shirt] }));
  getVariants.mockReturnValue(new Promise(() => undefined));
  update.mockImplementation(writeData);
  archive.mockResolvedValue({
    changed: true,
    product: { ...shirt, status: "archived", version: 2 },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("depois do aviso de que o produto mudou", { timeout: 30_000 }, () => {
  it("o nome não mexido mostra o novo e o segundo salvar não o desfaz", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    await typeDescription(user, "De lã");

    await saveAndBeTold(user);

    expect(nameField().value).toBe("Casaco");
    expect(descriptionField().value).toBe("De lã");

    await saveAndClose(user);
    expect(sent(1)).toMatchObject({
      description: "De lã",
      expectedVersion: 2,
      name: "Casaco",
    });
    expect(server.name).toBe("Casaco");
  });

  it("com o rascunho guardado por Esc e reaberto, o mesmo", async () => {
    const user = renderPage();
    await openProduct(user);
    await typeDescription(user, "De lã");
    await closeByEsc(user);
    otherDevice({ name: "Casaco" });
    await rereadByArchivingTheShirt(user);
    await openProduct(user, "Casaco");
    expect(nameField().value).toBe("Jaqueta");

    await saveAndBeTold(user);
    await showDetails(user);

    expect(nameField().value).toBe("Casaco");
    expect(descriptionField().value).toBe("De lã");

    await saveAndClose(user);
    expect(server).toMatchObject({ description: "De lã", name: "Casaco" });
  });

  it("os dois mudaram o nome: fica o digitado", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ description: "De couro", name: "Casaco" });
    await retype(user, nameField(), "Parka");

    await saveAndBeTold(user);
    await showDetails(user);

    expect(nameField().value).toBe("Parka");
    expect(descriptionField().value).toBe("De couro");

    await saveAndClose(user);
    expect(server).toMatchObject({ description: "De couro", name: "Parka" });
  });

  it("a categoria não mexida mostra a nova", async () => {
    server = { ...server, categoryId: coats.id };
    const user = renderPage();
    await openProduct(user);
    otherDevice({ categoryId: winter.id });
    await retype(user, nameField(), "Parka");
    expect(categoryField().textContent).toContain("Casacos");

    await saveAndBeTold(user);

    expect(categoryField().textContent).toContain("Inverno");
    await saveAndClose(user);
    expect(server).toMatchObject({ categoryId: winter.id, name: "Parka" });
  });

  it("espaço nas pontas não conta como mexido", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    await user.type(nameField(), " ");
    await typeDescription(user, "De lã");

    await saveAndBeTold(user);

    expect(nameField().value).toBe("Casaco");
  });

  it("uma segunda troca é comparada com o que o aviso anterior trouxe", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    await typeDescription(user, "De lã");
    await saveAndBeTold(user);
    otherDevice({ name: "Parka" });

    await saveAndBeTold(user);

    await waitFor(() => expect(nameField().value).toBe("Parka"));
    await saveAndClose(user);
    expect(server).toMatchObject({ description: "De lã", name: "Parka" });
  });

  it("sem conseguir reler o produto, nada muda e o salvar seguinte é recusado de novo", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    await typeDescription(user, "De lã");
    productList.mockRejectedValue(new Error("offline"));

    await saveAndBeTold(user);

    expect(nameField().value).toBe("Jaqueta");
    expect(descriptionField().value).toBe("De lã");

    await saveAndBeTold(user);
    expect(sent(1).expectedVersion).toBe(1);
    expect(server.name).toBe("Casaco");
  });

  it("sem nada mexido, Esc não guarda rascunho e reabrir mostra o produto de agora", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    await saveAndBeTold(user);
    expect(nameField().value).toBe("Casaco");

    await closeByEsc(user);
    otherDevice({ name: "Parka" });
    await rereadByArchivingTheShirt(user);
    await openProduct(user, "Parka");

    expect(nameField().value).toBe("Parka");
    await saveAndClose(user);
    expect(server.name).toBe("Parka");
  });

  it("com a lista ainda sem chegar, sem nada mexido o diálogo já não se diz alterado", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    // só a releitura do produto responde: a da lista, logo depois, não
    productList
      .mockImplementationOnce(async () => ({ products: [server, shirt] }))
      .mockReturnValue(new Promise(() => undefined));

    await saveAndBeTold(user);
    expect(screen.getByRole("heading", { name: "Casaco" })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: "Variantes" }));

    // com nada dos Dados por enviar o rodapé só fecha
    expect(
      screen.queryByRole("button", { name: "Salvar alterações" })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancelar" })).toBeNull();
  });

  it("a categoria criada no outro aparelho aparece pelo nome, antes de a lista chegar", async () => {
    server = { ...server, categoryId: coats.id };
    const user = renderPage();
    await openProduct(user);
    const summer = category(3, "Verão");
    categoryList.mockResolvedValue({ categories: [coats, winter, summer] });
    otherDevice({ categoryId: summer.id });
    productList
      .mockImplementationOnce(async () => ({ products: [server, shirt] }))
      .mockReturnValue(new Promise(() => undefined));

    await saveAndBeTold(user);

    expect(categoryField().textContent).toContain("Verão");
    expect(categoryField().textContent).not.toContain(summer.id);
  });

  it("sem conseguir ler a categoria nova, nada muda no formulário", async () => {
    server = { ...server, categoryId: coats.id };
    const user = renderPage();
    await openProduct(user);
    categoryList.mockRejectedValue(new Error("offline"));
    otherDevice({ categoryId: category(3, "Verão").id, name: "Casaco" });

    await saveAndBeTold(user);

    expect(nameField().value).toBe("Jaqueta");
    await saveAndBeTold(user);
    expect(sent(1).expectedVersion).toBe(1);
  });

  it("o que se digita enquanto o produto é relido fica", async () => {
    const user = renderPage();
    await openProduct(user);
    await typeDescription(user, "De lã");
    otherDevice({ name: "Casaco" });
    let answer: () => void = () => undefined;
    productList.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ products: [server, shirt] });
        })
    );

    await save(user);
    await waitFor(() => expect(productList).toHaveBeenCalledTimes(2));
    await retype(user, nameField(), "Parka");
    answer();
    await screen.findByText(CHANGED);

    expect(nameField().value).toBe("Parka");
    expect(descriptionField().value).toBe("De lã");
  });
});
