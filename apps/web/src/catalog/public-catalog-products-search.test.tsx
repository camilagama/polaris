// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProductsCard } from "./public-catalog-panels";

const RE_SOBRE = /^Sobre /;

const none = () => undefined;
const CHOSEN_COUNT = /^1 de 2 produtos no catálogo.$/;
const PRIVACY = "Custo, estoque e SKU nunca aparecem no catálogo.";

function product(id: string, name: string): ProductReadModel {
  return { id, name } as ProductReadModel;
}

function renderCard() {
  return render(
    <ProductsCard
      feedback={{ error: null, notice: null }}
      onChange={none}
      online
      pending={false}
      planBlocks={false}
      products={[product("a", "Calça jeans"), product("b", "Camiseta")]}
      shown={new Set(["a"])}
    />
  );
}

describe("o bloco Produtos do catálogo público", () => {
  afterEach(cleanup);

  it("conta só o que está no catálogo, e o resto vai para o (i) do título", async () => {
    renderCard();
    expect(screen.getByText(CHOSEN_COUNT).tagName).toBe("P");
    // as duas frases cinza saíram da tela: não estão na página antes de abrir o (i)
    expect(screen.queryByText(PRIVACY, { exact: false })).toBeNull();
    expect(
      screen.queryByText("sai do catálogo sozinho", { exact: false })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sobre Produtos" }));
    const tip = await screen.findByText(PRIVACY, { exact: false });
    expect(tip.textContent).toBe(
      "Produto arquivado ou removido sai do catálogo sozinho. Custo, estoque e SKU nunca aparecem no catálogo."
    );
  });

  it("o (i) é o único do bloco, junto do título", () => {
    renderCard();
    expect(screen.getAllByRole("button", { name: RE_SOBRE })).toHaveLength(1);
  });

  it("sem resultado, a frase fica centrada como nas outras listas", () => {
    renderCard();
    fireEvent.change(
      screen.getByRole("searchbox", { name: "Buscar produto" }),
      {
        target: { value: "tenis" },
      }
    );
    const notice = screen.getByText("Nenhum produto com “tenis”.");
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.parentElement?.className).toContain("text-center");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("a linha da lista tem py-3, como as outras listas", () => {
    renderCard();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.className).toContain("py-3");
      expect(row.className).not.toContain("py-2.5");
    }
  });
});
