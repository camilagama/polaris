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

const categoryList = vi.fn();
const getVariants = vi.fn();
const productList = vi.fn();
const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: (input: unknown) => categoryList(input) },
    product: {
      getVariants: () => getVariants(),
      list: (input: unknown) => productList(input),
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
const CATEGORY_FIELD = /Categoria/;
const CHANGED =
  "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente.";

const jacket: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000051",
  name: "Jaqueta",
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

const category = (
  n: number,
  name: string,
  status: CategoryReadModel["status"]
): CategoryReadModel => ({
  archivedAt: status === "archived" ? "2026-10-15T12:00:00.000Z" : null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  id: `0199c2d0-0000-7000-8000-00000000006${n}`,
  name,
  organizationId,
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
});

let server = jacket;

/** A write this server accepted, from this window or from another device. */
function move(change: Partial<ProductReadModel> = {}): void {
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
      throw Object.assign(new Error("CONFLICT"), {
        code: "CONFLICT",
        data: { reason: "product_version_conflict" },
        defined: true,
      });
    }
    const unchanged =
      categoryId === server.categoryId &&
      description === server.description &&
      name === server.name;
    if (!unchanged) {
      move({ categoryId, description, name });
    }
    resolve({ changed: !unchanged, product: server });
  });

/** The next save is written and its answer never comes. */
function cutAfterSaving() {
  update.mockImplementationOnce(async (input: UpdateInput) => {
    await writeData(input);
    throw new TypeError("Failed to fetch");
  });
}

const listNow = async () => ({ products: [server] });

type User = ReturnType<typeof userEvent.setup>;

async function openProduct(user: User, name = "Jaqueta") {
  await user.click(
    await screen.findByRole("button", { name: `Editar ${name}` })
  );
  await screen.findByRole("dialog");
}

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

const nameField = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD });

async function typeName(user: User, text: string) {
  await user.clear(nameField());
  await user.type(nameField(), text);
}

const saveButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Salvar alterações" });

async function save(user: User) {
  await waitFor(() => expect(saveButton().disabled).toBe(false));
  await user.click(saveButton());
}

/** The save went out and its failure is over: the button is back. */
async function saveAndFail(user: User, call: number) {
  await save(user);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(call));
  await screen.findByRole("button", { name: "Salvar alterações" });
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 40_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  window.sessionStorage.clear();
  server = jacket;
  categoryList.mockResolvedValue({ categories: [] });
  productList.mockImplementation(listNow);
  getVariants.mockReturnValue(new Promise(() => undefined));
  update.mockImplementation(writeData);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("dois envios seguidos sem resposta", () => {
  it("que gravaram não viram conflito no terceiro", async () => {
    cutAfterSaving();
    const user = renderPage();
    await openProduct(user);
    await typeName(user, "Casaco");
    await saveAndFail(user, 1);
    await screen.findByRole("button", { hidden: true, name: "Editar Casaco" });
    cutAfterSaving();
    await typeName(user, "Casaco de lã");
    await saveAndFail(user, 2);

    await save(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(CHANGED)).toBeNull();
    // the third save went out over what the second one left
    expect(update.mock.calls[2]?.[0]).toMatchObject({ expectedVersion: 3 });
  });
});

describe("a categoria que outro aparelho pôs no produto", () => {
  it("aparece pelo nome, com a marca de arquivada, quando já foi arquivada", async () => {
    const summer = category(1, "Verão", "archived");
    const all = [category(2, "Inverno", "active"), summer];
    categoryList.mockImplementation(async ({ status }) => ({
      categories: all.filter(
        (row) => status === "all" || row.status === status
      ),
    }));
    const user = renderPage();
    await openProduct(user);
    move({ categoryId: summer.id });
    // the read of the conflict answers; the list read after it is still on the way
    productList
      .mockImplementationOnce(listNow)
      .mockReturnValue(new Promise(() => undefined));

    await save(user);

    expect(await screen.findByText(CHANGED)).toBeTruthy();
    const field = screen.getByRole("combobox", { name: CATEGORY_FIELD });
    expect(field.textContent).toContain("Verão (arquivada)");
  });
});
