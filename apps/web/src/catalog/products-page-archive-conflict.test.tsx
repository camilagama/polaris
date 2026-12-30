// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const productList = vi.fn();
const categoryList = vi.fn();
const archive = vi.fn();
const restore = vi.fn();
const readPlan = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    category: {
      list: (input: unknown, options?: unknown) => categoryList(input, options),
    },
    product: {
      archive: (input: unknown) => archive(input),
      list: (input: unknown, options?: unknown) => productList(input, options),
      restore: (input: unknown) => restore(input),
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
const ASK_TO_REFRESH = "Atualize a lista";
const CHANGED_ELSEWHERE =
  "O produto mudou em outro lugar. A lista foi atualizada.";

const product = (status: "active" | "archived"): ProductReadModel => ({
  archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId,
  status,
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const conflict = () =>
  Object.assign(new Error("CONFLICT"), { code: "CONFLICT" });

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

beforeEach(() => {
  categoryList.mockImplementation(() => Promise.resolve({ categories: [] }));
  readPlan.mockImplementation(() => Promise.reject(new Error("no plan")));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe.each([
  { action: "archive", item: "Arquivar", mock: archive, status: "active" },
  { action: "restore", item: "Restaurar", mock: restore, status: "archived" },
] as const)("$action recusado por CONFLICT na tela de Produtos", (scenario) => {
  it("lê a lista de novo e diz que ela foi atualizada, sem mandar atualizar", async () => {
    const user = userEvent.setup();
    productList.mockImplementation(() =>
      Promise.resolve({ products: [product(scenario.status)] })
    );
    scenario.mock.mockImplementation(() => Promise.reject(conflict()));
    renderPage();

    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: scenario.item })
    );

    expect(
      await screen.findByText(
        `${scenario.item} “Jaqueta”: ${CHANGED_ELSEWHERE}`
      )
    ).toBeTruthy();
    expect(scenario.mock).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 1, organizationId })
    );
    await waitFor(() =>
      expect(productList.mock.calls.length).toBeGreaterThanOrEqual(2)
    );
    expect(screen.queryByText(ASK_TO_REFRESH, { exact: false })).toBeNull();
  });
});
