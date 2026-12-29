// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

const listing = vi.hoisted(() => ({
  setProducts: (_next: unknown[]): void => undefined,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
  },
}));

vi.mock("./use-products-data", async () => {
  const { useState } = await import("react");
  return {
    useProductsData: () => {
      const [products, setProducts] = useState<ProductReadModel[]>([jacket]);
      listing.setProducts = (next) => setProducts(next as ProductReadModel[]);
      return {
        categories: [],
        isLoading: false,
        loadError: null,
        products,
        refresh: () => undefined,
        syncStates: new Map(),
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

import { dialogEntries } from "@/ui/dialog-history";
import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductsPage } from "./products-page";

const LEFT = "“Jaqueta” mudou em outro aparelho e saiu desta lista.";

const scrolled = vi.fn();
let landStep: Array<() => void> = [];
const ownScrollIntoView = HTMLElement.prototype.scrollIntoView;

beforeEach(() => {
  scrolled.mockReset();
  landStep = [];
  HTMLElement.prototype.scrollIntoView = function scrollIntoView(
    this: HTMLElement,
    options?: boolean | ScrollIntoViewOptions
  ) {
    scrolled(this.textContent, options);
  };
  // the step back of the dialog's entry is on its way until the test lands it
  vi.spyOn(dialogEntries(), "afterSteps").mockImplementation((run) => {
    landStep.push(run);
  });
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = ownScrollIntoView;
  vi.restoreAllMocks();
});

async function openEditing() {
  const user = userEvent.setup();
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
    await screen.findByRole("button", { name: "Editar Jaqueta" })
  );
  await screen.findByRole("dialog");
  return user;
}

const closed = () =>
  vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const tasksRun = () =>
  act(() => new Promise<void>((done) => window.setTimeout(done, 0)));

describe("o aviso da saída fica à vista depois que a janela devolve a rolagem", () => {
  it("rola até o aviso só depois que o passo do histórico chega", async () => {
    await openEditing();

    act(() => listing.setProducts([]));
    await closed();
    await vi.waitFor(() => expect(landStep).toHaveLength(1));
    await tasksRun();
    expect(scrolled).not.toHaveBeenCalled();

    act(() => landStep[0]?.());

    await vi.waitFor(() =>
      expect(scrolled).toHaveBeenCalledWith(LEFT, { block: "nearest" })
    );
  });

  it("fechada sem aviso, a página fica onde estava", async () => {
    const user = await openEditing();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await closed();
    await tasksRun();
    act(() => {
      for (const run of landStep) {
        run();
      }
    });
    await tasksRun();

    expect(scrolled).not.toHaveBeenCalled();
  });
});
