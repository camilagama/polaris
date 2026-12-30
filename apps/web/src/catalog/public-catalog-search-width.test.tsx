// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductSearch } from "./products-page-parts";
import { ProductsCard } from "./public-catalog-panels";

const WIDTH_CAP = "md:max-w-sm";
const none = () => undefined;

function searchGroup(): HTMLElement {
  const group = screen
    .getByRole("searchbox", { name: "Buscar produto" })
    .closest("[data-slot='input-group']");
  if (!(group instanceof HTMLElement)) {
    throw new Error("a busca não está dentro do grupo de entrada");
  }
  return group;
}

describe("largura da busca de produtos", () => {
  afterEach(cleanup);

  it("no painel do catálogo público a busca ocupa a largura do painel, sem o teto da página Produtos", () => {
    render(
      <ProductsCard
        feedback={{ error: null, notice: null }}
        onChange={none}
        online
        pending={false}
        planBlocks={false}
        products={[{ id: "a", name: "Calça jeans" } as ProductReadModel]}
        shown={new Set(["a"])}
      />
    );
    expect(searchGroup().className).not.toContain(WIDTH_CAP);
  });

  it("na página Produtos o teto de md:max-w-sm continua", () => {
    render(<ProductSearch onChange={none} value="" />);
    expect(searchGroup().className).toContain(WIDTH_CAP);
  });
});

const HINT = "Produto, variante ou SKU";
const ROOT_PX = 16;
/** The group width under which the hint leaves the field, as on the products screen: 15 rem. */
const SWITCH_PX = 15 * ROOT_PX;

const shirt = {
  id: "b",
  name: "Camiseta",
  variants: [{ listPrice: "49.90", sku: "CAM-AZ-P", values: ["Azul", "P"] }],
} as unknown as ProductReadModel;

function openCatalogCard(groupWidth: number) {
  document.documentElement.style.fontSize = `${ROOT_PX}px`;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ width: groupWidth }) as DOMRect
  );
  render(
    <ProductsCard
      feedback={{ error: null, notice: null }}
      onChange={none}
      online
      pending={false}
      planBlocks={false}
      products={[{ id: "a", name: "Calça jeans" } as ProductReadModel, shirt]}
      shown={new Set()}
    />
  );
  return screen.getByRole("searchbox", { name: "Buscar produto" });
}

function searchBySku(field: HTMLElement) {
  fireEvent.change(field, { target: { value: "CAM-AZ-P" } });
  return screen
    .queryAllByRole("switch")
    .map((toggle) => toggle.getAttribute("aria-label"));
}

describe("a dica da busca no Catálogo público", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.documentElement.style.fontSize = "";
  });

  it("com o campo largo, fica dentro dele, e o SKU acha o produto", () => {
    const field = openCatalogCard(SWITCH_PX);

    expect(field.getAttribute("placeholder")).toBe(HINT);
    expect(field.hasAttribute("aria-describedby")).toBe(false);
    expect(searchBySku(field)).toEqual(["Mostrar Camiseta no catálogo"]);
  });

  it("com o campo estreito, vai para a linha sob ele, e o SKU acha o produto", () => {
    const field = openCatalogCard(SWITCH_PX - 1);

    expect(field.getAttribute("placeholder")).toBe("Buscar");
    const hint = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(hint)?.textContent).toBe(HINT);
    expect(searchBySku(field)).toEqual(["Mostrar Camiseta no catálogo"]);
  });
});
