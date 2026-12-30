// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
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

const ASK_TO_REFRESH =
  "Arquivar “Jaqueta”: O produto mudou em outro lugar. Atualize a lista e tente novamente.";
const REFRESHED = "A lista foi atualizada.";

function renderPage() {
  return render(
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
}

async function archiveJacket() {
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
}

describe("arquivar recusado por CONFLICT com a cópia local quando a sincronização não conclui", () => {
  it("a sincronização falha: não diz que a lista foi atualizada", async () => {
    archive.mockImplementation(() =>
      Promise.reject(Object.assign(new Error("CONFLICT"), { code: "CONFLICT" }))
    );
    syncNow.mockImplementation(() => Promise.reject(new Error("offline")));
    renderPage();

    await archiveJacket();

    expect(await screen.findByText(ASK_TO_REFRESH)).toBeTruthy();
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(screen.queryByText(REFRESHED, { exact: false })).toBeNull();
  });

  it("espera a sincronização terminar antes de dizer que a lista foi atualizada", async () => {
    archive.mockImplementation(() =>
      Promise.reject(Object.assign(new Error("CONFLICT"), { code: "CONFLICT" }))
    );
    let finishSync: () => void = () => undefined;
    syncNow.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishSync = resolve;
        })
    );
    renderPage();

    await archiveJacket();

    expect(await screen.findByText(ASK_TO_REFRESH)).toBeTruthy();
    expect(screen.queryByText(REFRESHED, { exact: false })).toBeNull();
    finishSync();
    expect(
      await screen.findByText(
        "Arquivar “Jaqueta”: O produto mudou em outro lugar. A lista foi atualizada."
      )
    ).toBeTruthy();
  });
});
