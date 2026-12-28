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
const restore = vi.fn();
const setVariantListPrice = vi.fn();
const setVariantSku = vi.fn();
const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: (input: unknown) => categoryList(input) },
    product: {
      archive: (input: unknown) => archive(input),
      getVariants: (input: unknown) => getVariants(input),
      list: (input: unknown) => productList(input),
      restore: (input: unknown) => restore(input),
      setVariantListPrice: (input: unknown) => setVariantListPrice(input),
      setVariantSku: (input: unknown) => setVariantSku(input),
      update: (input: unknown) => update(input),
    },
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
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const NAME_FIELD = /Nome do produto/;
const DESCRIPTION_FIELD = /Descrição/;
const PRICE_FIELD = /Preço de tabela/;
const SKU_FIELD = /SKU ·/;
const MORE_DETAILS = /Mais detalhes/;
const ARCHIVED_TAB = /Arquivados/;
const CHANGED =
  "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente.";

const product = (n: number, name: string): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000003${n}`,
  name,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const winter: CategoryReadModel = {
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Inverno",
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
};

// the server: a write takes the version it was made on; one that changes something moves it by one; texts are trimmed
let jacket = product(1, "Jaqueta");
let shirt = product(2, "Camisa");

const rowOf = (id: string) => (id === jacket.id ? jacket : shirt);

function store(next: ProductReadModel): ProductReadModel {
  if (next.id === jacket.id) {
    jacket = next;
  } else {
    shirt = next;
  }
  return next;
}

/** A write of another device, or one this server has just accepted. */
function move(
  id: string,
  change: Partial<ProductReadModel> = {}
): ProductReadModel {
  const row = rowOf(id);
  return store({ ...row, ...change, version: row.version + 1 });
}

const refusal = (code: string, status: number) =>
  Object.assign(new Error(code), { code, defined: true, status });
const noAnswer = () => new TypeError("Failed to fetch");

function write(
  id: string,
  expectedVersion: number,
  change: Partial<ProductReadModel> = {}
): ProductReadModel {
  if (expectedVersion !== rowOf(id).version) {
    throw Object.assign(refusal("CONFLICT", 409), {
      data: { reason: "product_version_conflict" },
    });
  }
  return move(id, change);
}

/** Archiving what is archived, or restoring what is active, writes nothing and asks no version, as on the server. */
function lifecycle(
  status: ProductReadModel["status"],
  input: { expectedVersion: number; id: string }
) {
  const row = rowOf(input.id);
  if (row.status === status) {
    return { changed: false, product: row };
  }
  return {
    changed: true,
    product: write(input.id, input.expectedVersion, {
      archivedAt: status === "archived" ? "2026-10-15T12:00:00.000Z" : null,
      status,
    }),
  };
}

function configuration(id: string) {
  return {
    configured: false,
    options: [],
    productId: id,
    productVersion: rowOf(id).version,
    variants: [
      {
        id: `default-${id}`,
        isDefault: true,
        listPrice: null,
        position: null,
        sku: null,
        values: [],
        version: 1,
      },
    ],
  };
}

interface VariantInput {
  expectedVersion: number;
  productId: string;
}

/** Only for writes that change the variant: these tests send no other. */
const writeVariant = ({ expectedVersion, productId }: VariantInput) =>
  new Promise((resolve) => {
    const written = write(productId, expectedVersion);
    resolve({
      changed: true,
      configuration: configuration(productId),
      product: written,
    });
  });

interface UpdateInput {
  categoryId: string | null;
  description: string | null;
  expectedVersion: number;
  id: string;
  name: string;
}

const writeData = ({
  categoryId,
  description,
  expectedVersion,
  id,
  name,
}: UpdateInput) =>
  new Promise((resolve) => {
    const row = rowOf(id);
    const data = {
      categoryId,
      description: description?.trim() || null,
      name: name.trim(),
    };
    const unchanged =
      expectedVersion === row.version &&
      data.categoryId === row.categoryId &&
      data.description === row.description &&
      data.name === row.name;
    resolve(
      unchanged
        ? { changed: false, product: row }
        : { changed: true, product: write(id, expectedVersion, data) }
    );
  });

/** The next save of the data is written and its answer never comes. */
function cutAfterSaving() {
  update.mockImplementationOnce(async (input: UpdateInput) => {
    await writeData(input);
    throw noAnswer();
  });
}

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

const nameField = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD });

async function typeName(user: User, text: string) {
  await user.clear(nameField());
  await user.type(nameField(), text);
}

async function descriptionField(user: User) {
  const details = screen.getByRole("button", { name: MORE_DETAILS });
  if (details.getAttribute("aria-expanded") !== "true") {
    await user.click(details);
  }
  return screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: DESCRIPTION_FIELD,
  });
}

async function save(user: User) {
  const button = () =>
    screen.getByRole<HTMLButtonElement>("button", {
      name: "Salvar alterações",
    });
  await waitFor(() => expect(button().disabled).toBe(false));
  await user.click(button());
}

/** The save went out and its failure is over: the button is back. */
async function saveAndFail(user: User, call: number) {
  await save(user);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(call));
  await screen.findByRole("button", { name: "Salvar alterações" });
}

async function savePrice(user: User, text: string) {
  await user.click(screen.getByRole("tab", { name: "Variantes" }));
  const field = await screen.findByRole("textbox", { name: PRICE_FIELD });
  await user.clear(field);
  await user.type(field, text);
  await user.click(screen.getByRole("button", { name: "Salvar preço" }));
}

async function saveSku(user: User, text: string) {
  await user.click(screen.getByRole("tab", { name: "Variantes" }));
  await user.type(
    await screen.findByRole("textbox", { name: SKU_FIELD }),
    text
  );
  await user.click(screen.getByRole("button", { name: "Salvar SKU" }));
}

const backToData = (user: User) =>
  user.click(screen.getByRole("tab", { name: "Dados" }));

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function closeByEsc(user: User) {
  await user.keyboard("{Escape}");
  await dialogGone();
}

/** The list, behind the open dialog, already shows this name. */
const listShows = (name: string) =>
  screen.findByRole("button", { hidden: true, name: `Editar ${name}` });

/** The save is refused as a change made elsewhere: it says so and the dialog stays. */
async function warnedOfChange() {
  expect(await screen.findByText(CHANGED)).toBeTruthy();
  expect(screen.getByRole("dialog")).toBeTruthy();
}

async function savedWithoutWarning() {
  await dialogGone();
  expect(screen.queryByText(CHANGED)).toBeNull();
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 40_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  jacket = product(1, "Jaqueta");
  shirt = product(2, "Camisa");
  categoryList.mockResolvedValue({ categories: [winter] });
  productList.mockImplementation(async ({ status }) => ({
    products: [jacket, shirt].filter((row) => row.status === status),
  }));
  getVariants.mockImplementation(async ({ id }) => configuration(id));
  update.mockImplementation(writeData);
  setVariantListPrice.mockImplementation(writeVariant);
  setVariantSku.mockImplementation(writeVariant);
  archive.mockImplementation(async (input) => lifecycle("archived", input));
  restore.mockImplementation(async (input) => lifecycle("active", input));
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("o salvar sem resposta", () => {
  it("com o nome digitado com espaço no fim, reenviar não acusa conflito", async () => {
    cutAfterSaving();
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco ");
    await saveAndFail(user, 1);
    await listShows("Casaco");

    await save(user);

    await savedWithoutWarning();
    expect(jacket.name).toBe("Casaco");
  });

  it("que não gravou não toma como próprio o mesmo nome dado em outro aparelho com outra categoria", async () => {
    update.mockRejectedValueOnce(noAnswer());
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await saveAndFail(user, 1);
    move(jacket.id, { categoryId: winter.id, name: "Casaco" });

    await save(user);

    await warnedOfChange();
    expect(jacket.categoryId).toBe(winter.id);
  });

  it("que gravou e teve outra escrita por cima, sem mudar os dados, avisa no reenvio", async () => {
    cutAfterSaving();
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await saveAndFail(user, 1);
    move(jacket.id);

    await save(user);

    await warnedOfChange();
  });

  it("que gravou, seguido do preço e do SKU salvos, não vira conflito", async () => {
    cutAfterSaving();
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await saveAndFail(user, 1);
    await savePrice(user, "10");
    await waitFor(() => expect(jacket.version).toBe(3));
    await saveSku(user, "CAS-1");
    await waitFor(() => expect(jacket.version).toBe(4));
    await backToData(user);

    await save(user);

    await savedWithoutWarning();
  });

  it("que não gravou não vale depois de um preço salvo, mesmo com o nome igual ao dado em outro aparelho", async () => {
    update.mockRejectedValueOnce(noAnswer());
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await saveAndFail(user, 1);
    await savePrice(user, "10");
    await waitFor(() => expect(jacket.version).toBe(2));
    move(jacket.id, { name: "Casaco" });
    await backToData(user);
    await typeName(user, "Casaco de lã");

    await save(user);

    await warnedOfChange();
    expect(jacket.name).toBe("Casaco");
  });

  it("de um preço que não gravou não faz o salvar dos Dados desfazer o nome trocado em outro aparelho", async () => {
    setVariantListPrice.mockRejectedValueOnce(noAnswer());
    const user = renderPage();
    await openProduct(user);
    await savePrice(user, "10");
    await waitFor(() => expect(setVariantListPrice).toHaveBeenCalled());
    move(jacket.id, { name: "Casaco" });
    await backToData(user);
    const description = await descriptionField(user);
    await user.type(description, "De lã");

    await save(user);

    await warnedOfChange();
    expect(jacket.name).toBe("Casaco");
  });

  it("com a leitura antes do reenvio falhando, vale a linha que a lista já mostra", async () => {
    cutAfterSaving();
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await saveAndFail(user, 1);
    await listShows("Casaco");
    productList.mockRejectedValueOnce(refusal("BAD_REQUEST", 400));

    await save(user);

    await savedWithoutWarning();
    expect(jacket.name).toBe("Casaco");
  });

  it("reconhecido como gravado passa a ser a base: a troca seguinte de outro aparelho aparece no campo", async () => {
    cutAfterSaving();
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await saveAndFail(user, 1);
    await listShows("Casaco");
    // the other device writes between the read before the second send and its arrival
    update.mockImplementationOnce(async (input: UpdateInput) => {
      move(jacket.id, { name: "Parka" });
      return await writeData(input);
    });

    await save(user);

    await warnedOfChange();
    expect(nameField().value).toBe("Parka");
  });
});

describe("o que não é escrita desta janela", () => {
  it("um SKU recusado não faz o Esc guardar o formulário sem nada digitado", async () => {
    setVariantSku.mockRejectedValueOnce(refusal("BAD_REQUEST", 400));
    const user = renderPage();
    await openProduct(user);
    move(jacket.id, { name: "Casaco" });
    await saveSku(user, "JAQ-1");
    await waitFor(() => expect(setVariantSku).toHaveBeenCalled());
    await savePrice(user, "10");
    await listShows("Casaco");
    await backToData(user);
    await closeByEsc(user);

    await openProduct(user, "Casaco");

    expect(nameField().value).toBe("Casaco");
  });

  it("o salvar sem resposta de um produto não faz o Esc de outro guardar o formulário sem nada digitado", async () => {
    update.mockRejectedValueOnce(noAnswer());
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await saveAndFail(user, 1);
    await closeByEsc(user);
    await openProduct(user, "Camisa");
    move(shirt.id, { name: "Regata" });
    await savePrice(user, "10");
    await listShows("Regata");
    await backToData(user);
    await closeByEsc(user);

    await openProduct(user, "Regata");

    expect(nameField().value).toBe("Regata");
  });

  it("um Desfazer que nada restaurou, porque outro aparelho já tinha restaurado, não vale como escrita própria", async () => {
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await closeByEsc(user);
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    const undo = await screen.findByRole("button", { name: "Desfazer" });
    move(jacket.id, { status: "active" });
    await user.click(undo);
    await screen.findByText("O produto “Jaqueta” já estava nesse estado.");
    await openProduct(user);

    await save(user);

    await warnedOfChange();
  });
});

describe("a releitura depois de uma recusa", () => {
  it("uma recusa que não é conflito não toma a versão nova: a troca ainda é avisada", async () => {
    update.mockRejectedValueOnce(refusal("TOO_MANY_REQUESTS", 429));
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Parka");
    move(jacket.id, { name: "Casaco" });
    await saveAndFail(user, 1);

    await save(user);

    await warnedOfChange();
    expect(jacket.name).toBe("Casaco");
  });

  it("do segundo produto da lista traz os dados dele", async () => {
    const user = renderPage();
    await openProduct(user, "Camisa");
    const description = await descriptionField(user);
    await user.type(description, "De linho");
    move(shirt.id, { name: "Regata" });

    await save(user);

    await warnedOfChange();
    expect(nameField().value).toBe("Regata");
  });

  it("de um produto arquivado mostra o nome trocado e o salvar seguinte conclui", async () => {
    jacket = {
      ...jacket,
      archivedAt: "2026-10-15T12:00:00.000Z",
      status: "archived",
    };
    const user = renderPage();
    await user.click(await screen.findByRole("tab", { name: ARCHIVED_TAB }));
    await openProduct(user);
    const description = await descriptionField(user);
    await user.type(description, "De lã");
    move(jacket.id, { name: "Casaco" });

    await save(user);

    await warnedOfChange();
    expect(nameField().value).toBe("Casaco");
    await save(user);
    await savedWithoutWarning();
    expect(jacket.description).toBe("De lã");
  });

  it("não depende de ler as categorias quando a categoria não mudou", async () => {
    jacket = { ...jacket, categoryId: winter.id };
    const user = renderPage();
    await openProduct(user);
    await screen.findAllByText("Inverno");
    const description = await descriptionField(user);
    await user.type(description, "De lã");
    move(jacket.id, { name: "Casaco" });
    categoryList.mockRejectedValue(refusal("BAD_REQUEST", 400));

    await save(user);

    await warnedOfChange();
    expect(nameField().value).toBe("Casaco");
  });

  it("descrição só com um espaço a mais não conta como mexida e não desfaz a de outro aparelho", async () => {
    jacket = { ...jacket, description: "De lã" };
    const user = renderPage();
    await openProduct(user);
    const description = await descriptionField(user);
    await user.type(description, " ");
    move(jacket.id, { description: "De algodão" });

    await save(user);

    await warnedOfChange();
    expect((await descriptionField(user)).value).toBe("De algodão");
    await save(user);
    await savedWithoutWarning();
    expect(jacket.description).toBe("De algodão");
  });
});
