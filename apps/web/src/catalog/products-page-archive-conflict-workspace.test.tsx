// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const archive = vi.fn();
const syncNow = vi.fn();
const refresh = vi.fn();
const readPlan = vi.fn();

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

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    product: { archive: (input: unknown) => archive(input) },
  },
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({
    dataVersion: 0,
    online: true,
    runtime: { syncNow: () => syncNow() },
    stores: {},
  }),
}));

vi.mock("./use-products-data", () => ({
  useProductsData: () => ({
    categories: [],
    isLoading: false,
    loadError: null,
    products: [jacket],
    refresh: () => refresh(),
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
import { ProductsPage } from "./products-page";

beforeEach(() => {
  syncNow.mockImplementation(() => Promise.resolve());
  readPlan.mockImplementation(() => Promise.reject(new Error("no plan")));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("arquivar recusado por CONFLICT com a cópia local pronta", () => {
  it("puxa do servidor e relê as linhas locais antes de dizer que a lista foi atualizada", async () => {
    const user = userEvent.setup();
    archive.mockImplementation(() =>
      Promise.reject(Object.assign(new Error("CONFLICT"), { code: "CONFLICT" }))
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

    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    expect(
      await screen.findByText(
        "Arquivar “Jaqueta”: O produto mudou em outro lugar. A lista foi atualizada."
      )
    ).toBeTruthy();
    await waitFor(() => expect(syncNow).toHaveBeenCalledTimes(1));
    expect(refresh).toHaveBeenCalled();
  });
});
