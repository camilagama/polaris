// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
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
import { CategoriesPage } from "./categories-page";
import { ProductsPage } from "./products-page";

const RETRY = { name: "Tentar novamente" };
const PRODUCTS_EMPTY = "Nenhum produto ainda.";
const PRODUCTS_ARCHIVED_EMPTY = "Nenhum produto arquivado.";
const CATEGORIES_EMPTY = "Nenhuma categoria ativa.";
const CATEGORIES_ARCHIVED_EMPTY = "Nenhuma categoria arquivada.";

function inStore(children: ReactNode) {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      {children}
    </StaticOrganizationProvider>
  );
}

function failThenHold(read: typeof productList, empty: object) {
  let settle: () => void = () => undefined;
  read.mockRejectedValueOnce(new Error("falha"));
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        settle = () => resolve(empty);
      })
  );
  return () => settle();
}

beforeEach(() => {
  productList.mockReset();
  categoryList.mockReset();
  readPlan.mockReset();
  productList.mockResolvedValue({ products: [] });
  categoryList.mockResolvedValue({ categories: [] });
  readPlan.mockRejectedValue(new Error("no plan"));
});

afterEach(() => {
  cleanup();
});

describe("Produtos: o foco depois de Tentar novamente", () => {
  it("leva o foco ao título durante a leitura e o deixa lá quando a lista aparece", async () => {
    const user = userEvent.setup();
    const settle = failThenHold(productList, { products: [] });
    inStore(<ProductsPage />);

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);

    const title = screen.getByRole("heading", { level: 1, name: "Produtos" });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(title.getAttribute("tabindex")).toBe("-1");

    await act(async () => settle());
    await screen.findByText(PRODUCTS_EMPTY);
    expect(document.activeElement).toBe(title);
  });

  it("não mexe no foco de quem já foi para a busca", async () => {
    failThenHold(productList, { products: [] });
    inStore(<ProductsPage />);

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    const search = screen.getByRole("searchbox", { name: "Buscar produto" });
    act(() => search.focus());
    act(() => retry.click());

    await waitFor(() => expect(screen.queryByRole("button", RETRY)).toBeNull());
    expect(document.activeElement).toBe(search);
  });

  it("não leva o foco ao título ao abrir a tela nem ao trocar o filtro de estado", async () => {
    const user = userEvent.setup();
    inStore(<ProductsPage />);

    await screen.findByText(PRODUCTS_EMPTY);
    const title = screen.getByRole("heading", { level: 1, name: "Produtos" });
    expect(document.activeElement).not.toBe(title);

    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await screen.findByText(PRODUCTS_ARCHIVED_EMPTY);
    expect(document.activeElement).not.toBe(title);
  });
});

describe("Categorias: o foco depois de Tentar novamente", () => {
  it("leva o foco ao título durante a leitura e o deixa lá quando a lista aparece", async () => {
    const user = userEvent.setup();
    const settle = failThenHold(categoryList, { categories: [] });
    inStore(<CategoriesPage />);

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);

    const title = screen.getByRole("heading", {
      level: 1,
      name: "Categorias",
    });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(title.getAttribute("tabindex")).toBe("-1");

    await act(async () => settle());
    await screen.findByText(CATEGORIES_EMPTY);
    expect(document.activeElement).toBe(title);
  });

  it("dentro da aba, o título só para leitor de tela recebe o foco sem mudar o desenho", async () => {
    const user = userEvent.setup();
    const settle = failThenHold(categoryList, { categories: [] });
    inStore(
      <TabPanelScope>
        <CategoriesPage />
      </TabPanelScope>
    );

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    await user.click(retry);

    const title = screen.getByRole("heading", {
      level: 2,
      name: "Categorias",
    });
    expect(title.className).toContain("sr-only");
    await waitFor(() => expect(document.activeElement).toBe(title));

    await act(async () => settle());
    await screen.findByText(CATEGORIES_EMPTY);
    expect(document.activeElement).toBe(title);
  });

  it("não mexe no foco de quem já foi para outro controle", async () => {
    failThenHold(categoryList, { categories: [] });
    inStore(<CategoriesPage />);

    const retry = await screen.findByRole("button", RETRY);
    act(() => retry.focus());
    const other = screen.getByRole("button", { name: "Nova categoria" });
    act(() => other.focus());
    act(() => retry.click());

    await waitFor(() => expect(screen.queryByRole("button", RETRY)).toBeNull());
    expect(document.activeElement).toBe(other);
  });

  it("não leva o foco ao título ao abrir a tela nem ao trocar o filtro de estado", async () => {
    const user = userEvent.setup();
    inStore(<CategoriesPage />);

    await screen.findByText(CATEGORIES_EMPTY);
    const title = screen.getByRole("heading", {
      level: 1,
      name: "Categorias",
    });
    expect(document.activeElement).not.toBe(title);

    await user.click(screen.getByRole("tab", { name: "Arquivadas" }));
    await screen.findByText(CATEGORIES_ARCHIVED_EMPTY);
    expect(document.activeElement).not.toBe(title);
  });
});
