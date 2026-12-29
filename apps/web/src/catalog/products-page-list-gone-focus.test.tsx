// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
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

interface Read {
  isLoading: boolean;
  loadError: string | null;
  products: ProductReadModel[];
}

const listing = vi.hoisted(() => ({
  set: (_next: unknown): void => undefined,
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
      const [read, setRead] = useState<Read>({
        isLoading: false,
        loadError: null,
        products: [jacket],
      });
      listing.set = (next) => setRead(next as Read);
      return {
        ...read,
        categories: [],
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

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductsPage } from "./products-page";

const RETRY = { name: "Tentar novamente" };
const FAILED = "Não foi possível carregar os produtos. Tente novamente.";

const reading = () =>
  act(() => listing.set({ isLoading: true, loadError: null, products: [] }));
const readFails = () =>
  act(() => listing.set({ isLoading: false, loadError: FAILED, products: [] }));
const readWorks = () =>
  act(() =>
    listing.set({ isLoading: false, loadError: null, products: [jacket] })
  );

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  listing.set = () => undefined;
});

function renderPage() {
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ProductsPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const rowButton = () => screen.getByRole("button", { name: "Editar Jaqueta" });
const title = () => screen.getByRole("heading", { level: 1, name: "Produtos" });

/** The alert is on screen, so the effects of the commit that drew it have run. */
const failureShown = () => screen.findByRole("button", RETRY);

describe("Produtos: a falha de leitura tira a lista", () => {
  it("com o foco numa linha, leva o foco ao título, e o 'Tentar novamente' que dá certo o mantém lá", async () => {
    const user = renderPage();
    act(() => rowButton().focus());

    readFails();
    await failureShown();
    expect(document.activeElement).toBe(title());

    const retry = screen.getByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);
    readWorks();
    await waitFor(() => expect(screen.queryByRole("button", RETRY)).toBeNull());
    expect(document.activeElement).toBe(title());
  });

  it("com as linhas já trocadas pelo esqueleto antes da falha, leva o foco ao título", async () => {
    renderPage();
    act(() => rowButton().focus());

    reading();
    readFails();
    await failureShown();

    expect(document.activeElement).toBe(title());
  });

  it.each([
    [
      "a busca",
      () => screen.getByRole("searchbox", { name: "Buscar produto" }),
    ],
    ["a aba de estado", () => screen.getByRole("tab", { name: "Ativos" })],
    [
      "'Novo produto'",
      () => screen.getByRole("button", { name: "Novo produto" }),
    ],
  ])("não mexe no foco de quem já foi para %s", async (_where, target) => {
    renderPage();
    act(() => rowButton().focus());
    act(() => target().focus());

    readFails();
    await failureShown();

    expect(document.activeElement).toBe(target());
  });

  it("não leva ao título quem tirou o foco da linha sem ir a outro controle", async () => {
    renderPage();
    act(() => rowButton().focus());
    act(() => rowButton().blur());

    readFails();
    await failureShown();

    expect(document.activeElement).toBe(document.body);
  });

  it("não tira o foco da janela aberta", async () => {
    const user = renderPage();
    await user.click(rowButton());
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true)
    );

    // the product stays in the data, so the dialog stays open over the failed list
    act(() =>
      listing.set({ isLoading: false, loadError: FAILED, products: [jacket] })
    );

    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});
