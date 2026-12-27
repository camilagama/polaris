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
  list: vi.fn(),
  session: vi.fn(),
  setVariantListPrice: vi.fn(),
  setVariantSku: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      getVariants: () => Promise.resolve(configuration()),
      list: api.list,
      setVariantListPrice: api.setVariantListPrice,
      setVariantSku: api.setVariantSku,
      update: api.update,
    },
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    forget: () => undefined,
    lastUserId: () => "user-a",
    read: api.session,
  },
  useConnectionOnline: () => true,
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

import { useAddress } from "../app-shell/address";
import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { takeKept } from "../lib/kept-for-return";
import { ProductsPage } from "./products-page";

const organizationId = "0199c2d0-0000-7000-8000-00000000a001";
const NAME_FIELD = /Nome do produto/;
const PRICE_FIELD = /Preço de tabela/;
const SKU_FIELD = /SKU ·/;
const CHANGED =
  "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente.";

const jacket: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

// the server of one product: every write takes the version it was made on and moves it by one
let server = jacket;
let variant = { listPrice: null as string | null, sku: null as string | null };

function otherDevice(change: Partial<ProductReadModel> = {}): void {
  server = { ...server, ...change, version: server.version + 1 };
}

function write(
  expectedVersion: number,
  change: Partial<ProductReadModel>
): ProductReadModel {
  if (expectedVersion !== server.version) {
    throw Object.assign(new Error("CONFLICT"), {
      code: "CONFLICT",
      data: { reason: "product_version_conflict" },
      defined: true,
    });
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

// a refusal is thrown inside the executor, so the call rejects as the transport's does
const writeVariant = (input: VariantInput) =>
  new Promise((resolve) => {
    const product = write(input.expectedVersion, {});
    variant = {
      listPrice:
        input.listPrice === undefined ? variant.listPrice : input.listPrice,
      sku: input.sku === undefined ? variant.sku : input.sku || null,
    };
    resolve({ changed: true, configuration: configuration(), product });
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

function Routes() {
  const { pathname } = useAddress();
  return pathname === "/products" ? (
    <TabPanelScope>
      <ProductsPage />
    </TabPanelScope>
  ) : (
    <p>Outra tela</p>
  );
}

function app(): User {
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <Routes />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const nameField = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD });

async function openProduct(user: User, listedName: string) {
  await user.click(
    await screen.findByRole("button", { name: `Editar ${listedName}` })
  );
  await screen.findByRole("dialog");
}

async function savePrice(user: User) {
  await user.type(
    await screen.findByRole("textbox", { name: PRICE_FIELD }),
    "10"
  );
  await user.click(screen.getByRole("button", { name: "Salvar preço" }));
}

async function saveSku(user: User) {
  await user.type(
    await screen.findByRole("textbox", { name: SKU_FIELD }),
    "JAQ-1"
  );
  await user.click(screen.getByRole("button", { name: "Salvar SKU" }));
}

const save = (user: User) =>
  user.click(screen.getByRole("button", { name: "Salvar alterações" }));

/**
 * The name typed and not saved, one field of the variant saved in the same dialog, and the person in another screen:
 * "Ver estoque" closes the dialog keeping the draft.
 */
async function leaveWithDraftAfter(part: (user: User) => Promise<void>) {
  const user = app();
  await openProduct(user, "Jaqueta");
  await user.type(nameField(), " de couro");
  await user.click(screen.getByRole("tab", { name: "Variantes" }));
  await part(user);
  // the list is read again only after the write was answered
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  expect(server.version).toBe(2);
  await user.click(screen.getByRole("tab", { name: "Dados" }));
  await user.click(screen.getByRole("link", { name: "Ver estoque" }));
  await screen.findByText("Outra tela");
  expect(screen.queryByRole("dialog")).toBeNull();
  return user;
}

async function comeBackAndSave(user: User, listedName: string) {
  window.history.back();
  await openProduct(user, listedName);
  expect(nameField().value).toBe("Jaqueta de couro");
  await save(user);
}

const sent = () => api.update.mock.calls.map(([input]) => input as UpdateInput);

const PARTS = [
  ["o preço", savePrice],
  ["o SKU", saveSku],
] as const;

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  server = jacket;
  variant = { listPrice: null, sku: null };
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/products");
  // memory of the module: what an earlier case left behind does not open in this one
  takeKept(`products:${organizationId}`);
  api.list
    .mockReset()
    .mockImplementation(() => Promise.resolve({ products: [server] }));
  api.session.mockReset().mockResolvedValue({
    body: { user: { email: "a@b.c", id: "user-a" } },
    status: 200,
  });
  api.setVariantListPrice.mockReset().mockImplementation(writeVariant);
  api.setVariantSku.mockReset().mockImplementation(writeVariant);
  api.update.mockReset().mockImplementation(writeData);
});

afterEach(() => {
  cleanup();
});

describe("voltar para Produtos com o rascunho guardado", {
  timeout: 30_000,
}, () => {
  it.each(PARTS)(
    "depois de salvar %s no mesmo diálogo, salvar o nome não acusa a própria escrita como troca de outro aparelho",
    async (_what, part) => {
      const user = await leaveWithDraftAfter(part);

      await comeBackAndSave(user, "Jaqueta");

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(sent().map((input) => input.expectedVersion)).toEqual([2]);
      expect(server.name).toBe("Jaqueta de couro");
      expect(screen.queryByText(CHANGED)).toBeNull();
    }
  );

  it.each(PARTS)(
    "depois de salvar %s, a troca feita por outro aparelho enquanto a pessoa estava fora é avisada",
    async (_what, part) => {
      const user = await leaveWithDraftAfter(part);
      otherDevice({ name: "Casaco" });

      await comeBackAndSave(user, "Casaco");

      expect(await screen.findByText(CHANGED)).toBeTruthy();
      // the base moved by the person's own write and no further
      expect(sent().map((input) => input.expectedVersion)).toEqual([2]);
      expect(server.name).toBe("Casaco");
      expect(nameField().value).toBe("Jaqueta de couro");
    }
  );
});
