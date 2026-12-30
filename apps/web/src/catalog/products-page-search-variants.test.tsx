// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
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
import { ProductsCard } from "./public-catalog-panels";

const organizationId = "org_1";
const EDIT = /^Editar /;

const product = (
  n: number,
  name: string,
  variants?: ProductReadModel["variants"]
): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-${String(n).padStart(12, "0")}`,
  name,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
  ...(variants ? { variants } : {}),
});

const withVariants = [
  product(1, "Camiseta", [
    { listPrice: "49.90", sku: "CAM-AZ-P", values: ["Azul", "P"] },
    { listPrice: "49.90", sku: "CAM-VM-G", values: ["Vermelha", "G"] },
  ]),
  product(2, "Calça jeans", [{ listPrice: null, sku: null, values: [] }]),
  product(3, "Caneca", [{ listPrice: null, sku: "7891234", values: [] }]),
];

async function open(products: ProductReadModel[]) {
  productList.mockImplementation(() => Promise.resolve({ products }));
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
  await screen.findByRole("button", { name: "Editar Caneca" });
  const field = screen.getByRole("searchbox", { name: "Buscar produto" });
  return {
    field,
    async search(text: string) {
      await user.clear(field);
      await user.type(field, text);
    },
  };
}

const rows = () =>
  screen
    .queryAllByRole("button", { name: EDIT })
    // the row's name is the hidden "Editar " followed by the product's name
    .map((row) => row.querySelector(".sr-only")?.parentElement?.textContent);

beforeEach(() => {
  categoryList.mockImplementation(() => Promise.resolve({ categories: [] }));
  readPlan.mockImplementation(() => Promise.reject(new Error("no plan")));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("busca da tela de Produtos", () => {
  // the test DOM has no width, so the field is narrow: the hint goes under it, as the field's description
  it("o campo diz o que aceita", async () => {
    const { field } = await open(withVariants);

    const hint = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(hint)?.textContent).toBe(
      "Produto, variante ou SKU"
    );
  });

  it.each([
    ["CAM-AZ-P", "Editar Camiseta"],
    ["891", "Editar Caneca"],
    ["camiseta azul", "Editar Camiseta"],
  ])("acha por “%s”", async (text, row) => {
    const { search } = await open(withVariants);

    await search(text);

    expect(rows()).toEqual([row]);
  });

  it("a contagem conta produtos, não variantes", async () => {
    const { search } = await open(withVariants);

    await search("cam-");

    expect(rows()).toEqual(["Editar Camiseta"]);
    expect(screen.queryByText("1 de 3 produtos")).not.toBeNull();
  });

  it("sem resultado, diz o texto digitado", async () => {
    const { search } = await open(withVariants);

    await search("azul g");

    expect(rows()).toEqual([]);
    expect(screen.queryByText("Nenhum produto com “azul g”.")).not.toBeNull();
  });

  it("com a leitura sem variantes, a busca por nome segue como antes", async () => {
    const { search } = await open([
      product(2, "Calça jeans"),
      product(3, "Caneca"),
    ]);

    await search("calca");

    expect(rows()).toEqual(["Editar Calça jeans"]);
    expect(screen.queryByText("1 de 2 produtos")).not.toBeNull();
  });
});

const none = () => undefined;

describe("busca do painel do catálogo público", () => {
  it("acha pelo SKU, e o campo diz o que aceita", async () => {
    const user = userEvent.setup();
    render(
      <ProductsCard
        feedback={{ error: null, notice: null }}
        onChange={none}
        online
        pending={false}
        planBlocks={false}
        products={withVariants}
        shown={new Set()}
      />
    );
    const field = screen.getByRole("searchbox", { name: "Buscar produto" });

    const hint = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(hint)?.textContent).toBe(
      "Produto, variante ou SKU"
    );
    await user.type(field, "CAM-AZ-P");

    expect(
      screen
        .queryAllByRole("switch")
        .map((toggle) => toggle.getAttribute("aria-label"))
    ).toEqual(["Mostrar Camiseta no catálogo"]);
  });
});
