// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const rows = vi.fn();
const update = vi.fn();

const organizationId = "org_1";
const NAME_FIELD = /Nome do produto/;
const CATEGORY_FIELD = /Categoria/;
const categoryRow = (id: string, name: string) => ({
  archivedAt: null,
  deletedAt: null,
  id,
  name,
  updatedAt: "2026-10-14T12:00:00.000Z",
});
const coats = categoryRow("0199c2d0-0000-7000-8000-000000000031", "Casacos");
const summer = categoryRow("0199c2d0-0000-7000-8000-000000000033", "Verão");
const jacket: ProductReadModel = {
  archivedAt: null,
  categoryId: coats.id,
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
const moved: ProductReadModel = {
  ...jacket,
  categoryId: summer.id,
  name: "Casaco",
  version: 2,
};

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    product: { update: (input: unknown) => update(input) },
  },
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({
    dataVersion: 0,
    online: true,
    runtime: { syncNow: () => Promise.resolve() },
    stores: {
      writer: {
        rows: (collection: string) => rows(collection),
        upsert: () => Promise.resolve(),
      },
    },
  }),
}));

// the screen still lists what it read at first: the new category only comes with the read of the copy
vi.mock("./use-products-data", async () => {
  const { useState } = await import("react");
  return {
    useProductsData: () => {
      const [categories, takeCategories] = useState([
        { ...coats, createdAt: coats.updatedAt, organizationId },
      ]);
      return {
        categories: categories.map((category) => ({
          ...category,
          status: "active",
        })),
        isLoading: false,
        loadError: null,
        products: [jacket],
        refresh: () => Promise.resolve(true),
        syncStates: new Map(),
        takeCategories,
      };
    },
  };
});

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
import { toLocalProductRow } from "./local-products";
import { ProductsPage } from "./products-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("campo não mexido com a cópia do aparelho", {
  timeout: 30_000,
}, () => {
  it("o nome e a categoria nova vêm da cópia sincronizada", async () => {
    rows.mockImplementation((collection: string) =>
      Promise.resolve(
        collection === "products" ? [toLocalProductRow(moved)] : [coats, summer]
      )
    );
    update.mockRejectedValueOnce(
      Object.assign(new Error("CONFLICT"), {
        code: "CONFLICT",
        data: { reason: "product_version_conflict" },
        defined: true,
      })
    );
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
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Editar Jaqueta" })
    );

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText(
      "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente."
    );

    expect(
      screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD }).value
    ).toBe("Casaco");
    expect(
      screen.getByRole("combobox", { name: CATEGORY_FIELD }).textContent
    ).toContain("Verão");
  });
});
