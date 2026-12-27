// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rows = vi.fn();
const syncNow = vi.fn();
const update = vi.fn();

const organizationId = "org_1";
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
const renamed: ProductReadModel = { ...jacket, name: "Casaco", version: 2 };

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
    runtime: { syncNow: () => syncNow() },
    stores: {
      writer: {
        rows: (collection: string) => rows(collection),
        upsert: () => Promise.resolve(),
      },
    },
  }),
}));

// the list on screen never catches up: what the save knows of the other device comes from its own read of the copy
vi.mock("./use-products-data", () => ({
  useProductsData: () => ({
    categories: [],
    isLoading: false,
    loadError: null,
    products: [jacket],
    refresh: () => Promise.resolve(true),
    syncStates: new Map(),
  }),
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
import { toLocalProductRow } from "./local-products";
import { ProductsPage } from "./products-page";

const CHANGED =
  "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente.";

beforeEach(() => {
  syncNow.mockResolvedValue(undefined);
  rows.mockImplementation((collection: string) =>
    Promise.resolve(
      collection === "products" ? [toLocalProductRow(renamed)] : []
    )
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("conflito ao salvar com a cópia do aparelho", {
  timeout: 30_000,
}, () => {
  it("sincroniza, lê a linha da cópia e só então o salvar seguinte leva a versão dela", async () => {
    update
      .mockRejectedValueOnce(
        Object.assign(new Error("CONFLICT"), {
          code: "CONFLICT",
          data: { reason: "product_version_conflict" },
          defined: true,
        })
      )
      .mockResolvedValue({
        changed: true,
        product: { ...jacket, version: 3 },
      });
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
    const save = () =>
      user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await save();
    expect(await screen.findByText(CHANGED)).toBeTruthy();
    expect(syncNow).toHaveBeenCalled();
    await save();

    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[0]?.[0]).toMatchObject({ expectedVersion: 1 });
    expect(update.mock.calls[1]?.[0]).toMatchObject({ expectedVersion: 2 });
  });
});
