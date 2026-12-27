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

const archive = vi.fn();
const configureVariants = vi.fn();
const getVariants = vi.fn();
const productList = vi.fn();
const restore = vi.fn();
const setVariantListPrice = vi.fn();
const setVariantSku = vi.fn();
const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      archive: (input: unknown) => archive(input),
      configureVariants: (input: unknown) => configureVariants(input),
      getVariants: () => getVariants(),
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
const PRICE_FIELD = /Preço de tabela/;
const SKU_FIELD = /SKU ·/;
const COLOR_VALUES = /^Valores de cor/i;
const CLEAR_SKU = /Limpar SKU/;
const ADD_ALL = /^Adicionar (todas|as)/;
const DESCRIPTION_FIELD = /Descrição/;
const MORE_DETAILS = /Mais detalhes/;
const CHANGED =
  "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente.";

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

// the server of one product: every write takes the version it was made on and moves it by one
let server = product(1, "Jaqueta");
let variant = { listPrice: null as string | null, sku: null as string | null };
const shirt = product(2, "Camisa");

const conflict = () =>
  Object.assign(new Error("CONFLICT"), {
    code: "CONFLICT",
    data: { reason: "product_version_conflict" },
    defined: true,
  });
const noAnswer = () => new TypeError("Failed to fetch");

function otherDevice(change: Partial<ProductReadModel> = {}): void {
  server = { ...server, ...change, version: server.version + 1 };
}

function write(
  expectedVersion: number,
  change: Partial<ProductReadModel>
): ProductReadModel {
  if (expectedVersion !== server.version) {
    throw conflict();
  }
  otherDevice(change);
  return server;
}

function configuration() {
  return {
    configured: false,
    options: [],
    productId: server.id,
    productVersion: server.version,
    variants: [
      {
        id: "v0",
        isDefault: true,
        position: null,
        values: [],
        version: 1,
        ...variant,
      },
    ],
  };
}

interface VariantInput {
  expectedVersion: number;
  listPrice?: string | null;
  sku?: string;
}

const writeVariant = (input: VariantInput) =>
  new Promise((resolve) => {
    const written = write(input.expectedVersion, {});
    variant = {
      listPrice:
        input.listPrice === undefined ? variant.listPrice : input.listPrice,
      sku: input.sku === undefined ? variant.sku : input.sku || null,
    };
    resolve({
      changed: true,
      configuration: configuration(),
      product: written,
    });
  });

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
    resolve({
      changed: true,
      product: write(expectedVersion, { categoryId, description, name }),
    });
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

async function typeDescription(user: User, text: string) {
  const details = screen.getByRole("button", { name: MORE_DETAILS });
  if (details.getAttribute("aria-expanded") !== "true") {
    await user.click(details);
  }
  const field = screen.getByRole("textbox", { name: DESCRIPTION_FIELD });
  await user.clear(field);
  await user.type(field, text);
}

async function save(user: User) {
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

const sent = (call: number) => update.mock.calls[call]?.[0] as UpdateInput;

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
  variant = { listPrice: null, sku: null };
  productList.mockImplementation(async () => ({ products: [server, shirt] }));
  getVariants.mockImplementation(async () => configuration());
  update.mockImplementation(writeData);
  setVariantListPrice.mockImplementation(writeVariant);
  setVariantSku.mockImplementation(writeVariant);
  archive.mockResolvedValue({
    changed: true,
    product: { ...shirt, status: "archived", version: 2 },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("a troca feita em outro aparelho", { timeout: 30_000 }, () => {
  it("com o diálogo aberto e a lista relida, salvar leva a versão da abertura, avisa e não desfaz o nome; o salvar seguinte leva a relida", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    await savePrice(user, "10");
    await backToData(user);
    await screen.findByRole("button", { hidden: true, name: "Editar Casaco" });
    await typeDescription(user, "De lã");

    await save(user);

    expect(await screen.findByText(CHANGED)).toBeTruthy();
    expect(sent(0).expectedVersion).toBe(1);
    expect(server.name).toBe("Casaco");
    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD }).value
    ).toBe("Casaco");

    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent(1).expectedVersion).toBe(3);
    expect(server.description).toBe("De lã");
    expect(server.name).toBe("Casaco");
  });

  it("com o rascunho guardado por Esc e reaberto, salvar leva a versão da abertura e o seguinte a relida", async () => {
    const user = renderPage();
    await openProduct(user);
    await typeDescription(user, "De lã");
    await closeByEsc(user);
    otherDevice({ name: "Casaco" });
    await rereadByArchivingTheShirt(user);
    await openProduct(user, "Casaco");

    await save(user);

    expect(await screen.findByText(CHANGED)).toBeTruthy();
    expect(sent(0).expectedVersion).toBe(1);
    expect(server.name).toBe("Casaco");

    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent(1).expectedVersion).toBe(2);
  });

  it("sem nada digitado, Esc e reabrir depois da troca usa o produto de agora", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    await savePrice(user, "10");
    await screen.findByRole("button", { hidden: true, name: "Editar Casaco" });
    await backToData(user);
    await closeByEsc(user);
    await openProduct(user, "Casaco");

    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD }).value
    ).toBe("Casaco");
    await typeDescription(user, "De lã");
    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(server.name).toBe("Casaco");
  });

  it("uma troca que chega depois do aviso é avisada de novo", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    await typeDescription(user, "De lã");
    await save(user);
    await screen.findByText(CHANGED);

    otherDevice({ name: "Parka" });
    await save(user);

    expect(await screen.findByText(CHANGED)).toBeTruthy();
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(sent(1).expectedVersion).toBe(2);
    expect(server.name).toBe("Parka");
  });

  it("um preço salvo por cima da troca não faz o salvar dos Dados passar por cima dela, mesmo sem a lista relida", async () => {
    const user = renderPage();
    await openProduct(user);
    otherDevice({ name: "Casaco" });
    productList.mockReturnValue(new Promise(() => undefined));
    await savePrice(user, "10");
    await waitFor(() => expect(server.version).toBe(3));
    await backToData(user);
    await typeDescription(user, "De lã");

    await save(user);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(sent(0).expectedVersion).toBe(1);
    expect(server.name).toBe("Casaco");
  });
});

describe("o que a própria janela gravou", { timeout: 30_000 }, () => {
  it.each([
    ["o preço", (user: User) => savePrice(user, "10")],
    ["o SKU", (user: User) => saveSku(user, "JAQ-1")],
  ])("salvar %s e depois os Dados não acusa conflito", async (_what, part) => {
    const user = renderPage();
    await openProduct(user);
    await part(user);
    await waitFor(() => expect(server.version).toBe(2));
    await backToData(user);
    await typeDescription(user, "De lã");

    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent(0).expectedVersion).toBe(2);
    expect(screen.queryByText(CHANGED)).toBeNull();
  });

  it("o preço salvo antes da lista ser relida vale também para o rascunho reaberto", async () => {
    const user = renderPage();
    await openProduct(user);
    await typeDescription(user, "De lã");
    // a lista responde com a linha de antes, como a cópia do aparelho que ainda não sincronizou
    productList.mockResolvedValue({
      products: [product(1, "Jaqueta"), shirt],
    });
    await savePrice(user, "10");
    await waitFor(() => expect(server.version).toBe(2));
    await backToData(user);
    await closeByEsc(user);
    await openProduct(user);

    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent(0).expectedVersion).toBe(2);
  });

  it("salvar os Dados e reabrir antes da lista ser relida não acusa conflito", async () => {
    productList.mockResolvedValue({
      products: [product(1, "Jaqueta"), shirt],
    });
    const user = renderPage();
    await openProduct(user);
    await typeDescription(user, "De lã");
    await save(user);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openProduct(user);
    await typeDescription(user, "De algodão");

    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent(1).expectedVersion).toBe(2);
    expect(server.description).toBe("De algodão");
  });

  it("um preço gravado sem resposta não vira conflito nos Dados", async () => {
    setVariantListPrice.mockImplementationOnce(async (input: VariantInput) => {
      await writeVariant(input);
      throw noAnswer();
    });
    const user = renderPage();
    await openProduct(user);
    await savePrice(user, "10");
    await waitFor(() => expect(server.version).toBe(2));
    await backToData(user);
    await typeDescription(user, "De lã");

    await save(user);

    await waitFor(() => expect(server.description).toBe("De lã"));
    expect(sent(0).expectedVersion).toBe(2);
    expect(screen.queryByText(CHANGED)).toBeNull();
  });

  it("um envio dos Dados que gravou sem resposta, seguido de reenvio, não acusa conflito", async () => {
    update.mockImplementationOnce(async (input: UpdateInput) => {
      await writeData(input);
      throw noAnswer();
    });
    const user = renderPage();
    await openProduct(user);
    await typeDescription(user, "  De lã  ");
    await save(user);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(server.version).toBe(2));

    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent(1).expectedVersion).toBe(2);
    expect(screen.queryByText(CHANGED)).toBeNull();
  });

  it("o reenvio depois de um envio sem resposta que não gravou avisa a troca do outro aparelho", async () => {
    update.mockRejectedValueOnce(noAnswer());
    const user = renderPage();
    await openProduct(user);
    await typeDescription(user, "De lã");
    await save(user);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    otherDevice({ name: "Casaco" });

    await save(user);

    expect(await screen.findByText(CHANGED)).toBeTruthy();
    expect(sent(1).expectedVersion).toBe(1);
    expect(server.name).toBe("Casaco");
  });

  it("limpar o SKU da variante padrão e configurar as variantes não viram conflito", async () => {
    variant = { listPrice: null, sku: "JAQ-1" };
    configureVariants.mockImplementation((input: VariantInput) =>
      writeVariant({ expectedVersion: input.expectedVersion })
    );
    const user = renderPage();
    await openProduct(user);
    await user.click(screen.getByRole("tab", { name: "Variantes" }));
    await user.click(await screen.findByRole("checkbox", { name: "Cor" }));
    await user.click(screen.getByRole("button", { name: CLEAR_SKU }));
    await waitFor(() => expect(server.version).toBe(2));
    await user.type(
      screen.getByRole("textbox", { name: COLOR_VALUES }),
      "Azul,"
    );
    await user.click(screen.getByRole("button", { name: ADD_ALL }));
    await user.click(screen.getByRole("button", { name: "Salvar variantes" }));
    await waitFor(() => expect(server.version).toBe(3));
    await backToData(user);
    await typeDescription(user, "De lã");

    await save(user);

    await waitFor(() => expect(server.description).toBe("De lã"));
    expect(sent(0).expectedVersion).toBe(3);
  });

  it("dois envios sem resposta seguidos na aba Variantes não viram conflito", async () => {
    const lost = async (input: VariantInput) => {
      await writeVariant(input);
      throw noAnswer();
    };
    setVariantListPrice.mockImplementationOnce(lost);
    setVariantSku.mockImplementationOnce(lost);
    const user = renderPage();
    await openProduct(user);
    await savePrice(user, "10");
    await user.click(
      await screen.findByRole("button", { name: "Atualizar variantes" })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Atualizar variantes" })
      ).toBeNull()
    );
    await saveSku(user, "JAQ-1");
    await waitFor(() => expect(server.version).toBe(3));
    await backToData(user);
    await typeDescription(user, "De lã");

    await save(user);

    await waitFor(() => expect(server.description).toBe("De lã"));
    expect(sent(0).expectedVersion).toBe(3);
  });

  it("Esc depois de um envio sem resposta que gravou guarda o que foi redigitado", async () => {
    update.mockImplementationOnce(async (input: UpdateInput) => {
      await writeData(input);
      throw noAnswer();
    });
    const user = renderPage();
    await openProduct(user);
    const nameField = () =>
      screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD });
    await user.clear(nameField());
    await user.type(nameField(), "Casaco");
    await save(user);
    await screen.findByRole("button", { name: "Editar Casaco", hidden: true });
    await user.clear(nameField());
    await user.type(nameField(), "Jaqueta");
    await closeByEsc(user);
    await openProduct(user, "Casaco");

    expect(nameField().value).toBe("Jaqueta");
    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(server.name).toBe("Jaqueta");
    expect(sent(1).expectedVersion).toBe(2);
  });

  it("arquivar e desfazer o próprio produto não vira conflito no rascunho guardado", async () => {
    archive.mockImplementation(async () => ({
      changed: true,
      product: write(server.version, {}),
    }));
    restore.mockImplementation(async () => ({
      changed: true,
      product: write(server.version, {}),
    }));
    const user = renderPage();
    await openProduct(user);
    await typeDescription(user, "De lã");
    await closeByEsc(user);
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    await user.click(await screen.findByRole("button", { name: "Desfazer" }));
    await waitFor(() => expect(server.version).toBe(3));
    await openProduct(user);

    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent(0).expectedVersion).toBe(3);
  });
});
