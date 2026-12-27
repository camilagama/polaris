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
  delete: vi.fn(),
  getVariants: vi.fn(),
  list: vi.fn(),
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
import { hasUnsentWork } from "../lib/unsent-work";
import { ProductsPage } from "./products-page";

const ORGANIZATION = {
  id: "org_1",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const archived = (n: number, name: string): ProductReadModel => ({
  archivedAt: "2026-10-14T12:00:00.000Z",
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000002${n}`,
  name,
  organizationId: ORGANIZATION.id,
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const boot = archived(1, "Bota");
const cap = archived(2, "Boné");

const DELETE_NAME_FIELD = /Digite o nome do produto/;

let catalog: ProductReadModel[] = [];

type User = ReturnType<typeof userEvent.setup>;

async function openMenu(user: User, name: string, item: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/products");
  catalog = [boot, cap];
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products:
        status === "all"
          ? catalog
          : catalog.filter((item) => item.status === status),
    })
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
    productId: boot.id,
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

describe("Produtos: excluir um produto e as variantes digitadas em outro", () => {
  it("as Variantes digitadas no produto A continuam depois de excluir o produto B", async () => {
    const user = userEvent.setup();
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <TabPanelScope>
          <ProductsPage />
        </TabPanelScope>
      </StaticOrganizationProvider>
    );
    // only an archived product can be deleted
    await user.click(await screen.findByRole("tab", { name: "Arquivados" }));
    await openMenu(user, "Bota", "Variantes");
    await user.click(await screen.findByRole("checkbox", { name: "Cor" }));
    await user.keyboard("{Escape}");
    await gone();

    await openMenu(user, "Boné", "Excluir…");
    await user.type(
      await screen.findByRole("textbox", { name: DELETE_NAME_FIELD }),
      "Boné"
    );
    await user.click(screen.getByRole("button", { name: "Excluir produto" }));
    await gone();
    await screen.findByText("Produto “Boné” excluído.");

    expect(hasUnsentWork()).toBe(true);
    await openMenu(user, "Bota", "Variantes");
    const box = await screen.findByRole("checkbox", { name: "Cor" });
    expect(box.getAttribute("aria-checked")).toBe("true");
  });
});
