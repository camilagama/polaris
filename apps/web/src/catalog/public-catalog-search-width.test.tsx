// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
