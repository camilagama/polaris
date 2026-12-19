// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const productList = vi.fn();
const categoryList = vi.fn();
const readPlan = vi.fn();
const chunk = vi.hoisted(() => ({
  arrive: (): void => undefined,
  loads: 0,
  waiting: Promise.resolve(),
}));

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
vi.mock("./product-import/product-import-dialog", async (importOriginal) => {
  chunk.loads += 1;
  await chunk.waiting;
  return importOriginal();
});

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductsPage } from "./products-page";

beforeEach(() => {
  chunk.loads = 0;
  chunk.waiting = new Promise<void>((resolve) => {
    chunk.arrive = resolve;
  });
  productList.mockImplementation(() => Promise.resolve({ products: [] }));
  categoryList.mockImplementation(() => Promise.resolve({ categories: [] }));
  readPlan.mockImplementation(() => Promise.reject(new Error("no plan")));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Importar planilha enquanto o diálogo de Produtos carrega", () => {
  it("fica aria-busy e aria-disabled, um segundo toque não pede de novo, e volta ao normal quando o diálogo abre", async () => {
    render(
      <StaticOrganizationProvider
        organization={{
          id: "org_1",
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
    const button = await screen.findByRole("button", {
      name: "Importar planilha",
    });
    expect(button.hasAttribute("aria-busy")).toBe(false);

    await userEvent.click(button);
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.textContent).toBe("Importar planilha");

    await userEvent.click(button);
    expect(chunk.loads).toBe(1);
    expect(screen.queryByRole("dialog")).toBeNull();

    chunk.arrive();
    expect(
      await screen.findByRole("dialog", { name: "Importar planilha" })
    ).toBeTruthy();
    expect(chunk.loads).toBe(1);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });
});
