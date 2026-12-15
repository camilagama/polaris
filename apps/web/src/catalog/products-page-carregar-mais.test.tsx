// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const productList = vi.fn();
const categoryList = vi.fn();
const readPlan = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    category: {
      list: (input: unknown, options?: unknown) => categoryList(input, options),
    },
    product: {
      list: (input: unknown, options?: unknown) => productList(input, options),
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
import { LoadMoreButton } from "./screen-parts";

const organizationId = "org_1";
const PAGE_SIZE = 50;
const MORE = { name: "Carregar mais" } as const;

const product = (n: number): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-${String(n).padStart(12, "0")}`,
  name: `Peça ${String(n).padStart(3, "0")}`,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const answer = (count: number) =>
  productList.mockImplementation(() =>
    Promise.resolve({
      products: Array.from({ length: count }, (_, index) => product(index + 1)),
    })
  );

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

describe("Carregar mais na tela de Produtos", () => {
  it("é a última linha da moldura, ghost, depois da última linha da lista", async () => {
    answer(PAGE_SIZE + 1);
    renderPage();

    const button = await screen.findByRole("button", MORE);
    const more = button.closest("[data-list-block-more]");
    expect(more).not.toBeNull();
    const frame = more?.closest("[data-list-block]");
    expect(frame).not.toBeNull();
    expect(button.className).not.toContain("border-border");
    expect(button.className).not.toContain("shadow-xs");
    expect(button.className).not.toContain("justify-self-start");

    expect(screen.getAllByRole("listitem")).toHaveLength(PAGE_SIZE);
    const lines = Array.from(
      frame?.querySelectorAll("li, [data-list-block-more]") ?? []
    );
    expect(lines.at(-1)).toBe(more);
    expect(more?.closest("ul")).toBeNull();
  });

  it("o clique mostra mais 50 e leva o foco ao primeiro controle da primeira linha nova", async () => {
    const user = userEvent.setup();
    answer(PAGE_SIZE + 3);
    renderPage();

    await user.click(await screen.findByRole("button", MORE));

    await waitFor(() =>
      expect(screen.getAllByRole("listitem")).toHaveLength(PAGE_SIZE + 3)
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", {
          name: `Editar Peça ${String(PAGE_SIZE + 1).padStart(3, "0")}`,
        })
      )
    );
    expect(screen.queryByRole("button", MORE)).toBeNull();
  });

  it("com 50 produtos ou menos o botão não aparece", async () => {
    answer(PAGE_SIZE);
    renderPage();

    await screen.findByText("Peça 050");
    expect(screen.queryByRole("button", MORE)).toBeNull();
  });

  it("com a lista vazia o botão não aparece", async () => {
    answer(0);
    renderPage();

    await screen.findByText("Nenhum produto ainda.");
    expect(screen.queryByRole("button", MORE)).toBeNull();
  });

  it("com busca sem resultado o botão não aparece", async () => {
    const user = userEvent.setup();
    answer(PAGE_SIZE + 1);
    renderPage();

    await screen.findByRole("button", MORE);
    await user.type(screen.getByLabelText("Buscar produto"), "zzzz");

    await screen.findByText("Nenhum produto com “zzzz”.");
    expect(screen.queryByRole("button", MORE)).toBeNull();
  });
});

describe("Carregar mais do catálogo público", () => {
  it("segue de contorno, solto abaixo da lista, sem moldura", () => {
    render(<LoadMoreButton listLabel="Fotos" onClick={vi.fn()} shown={2} />);

    const button = screen.getByRole("button", MORE);
    expect(button.className).toContain("border-border");
    expect(button.className).toContain("justify-self-start");
  });
});
