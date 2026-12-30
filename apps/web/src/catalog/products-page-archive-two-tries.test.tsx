// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const archive = vi.fn();
const syncNow = vi.fn();

const organizationId = "org_1";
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
const products = [product(1, "Jaqueta"), product(2, "Camisa")];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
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
    products,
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
import { ProductsPage } from "./products-page";

const ASK_TO_REFRESH =
  "O produto mudou em outro lugar. Atualize a lista e tente novamente.";
const REFRESHED = "A lista foi atualizada.";
const askOf = (name: string) => `Arquivar “${name}”: ${ASK_TO_REFRESH}`;

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  archive.mockImplementation(() =>
    Promise.reject(Object.assign(new Error("CONFLICT"), { code: "CONFLICT" }))
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("duas recusas por CONFLICT seguidas", { timeout: 30_000 }, () => {
  it("a sincronização da primeira não diz que a lista foi atualizada enquanto a da segunda não termina", async () => {
    let finishFirstSync: () => void = () => undefined;
    syncNow
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishFirstSync = resolve;
          })
      )
      .mockImplementation(() => new Promise(() => undefined));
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
    const archiveByMenu = async (name: string) => {
      await user.click(
        await screen.findByRole("button", { name: `Mais ações para ${name}` })
      );
      await user.click(
        await screen.findByRole("menuitem", { name: "Arquivar" })
      );
      await screen.findByText(askOf(name));
    };
    await archiveByMenu("Jaqueta");
    await archiveByMenu("Camisa");

    await act(async () => {
      finishFirstSync();
      await Promise.resolve();
    });

    expect(screen.getByText(askOf("Camisa"))).toBeTruthy();
    expect(screen.queryByText(REFRESHED, { exact: false })).toBeNull();
  });
});
