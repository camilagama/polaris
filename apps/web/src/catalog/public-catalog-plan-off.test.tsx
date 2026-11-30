// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PLAN_NOTICE_ID, ProductsCard } from "./public-catalog-panels";

const PLAN_NOTICE_TEXT =
  "O catálogo público faz parte do plano Pro. Você pode ver o que já está guardado, mas só poderá salvar o perfil e escolher produtos quando o plano incluir.";
const LABELS = ["Mostrar no catálogo", "Mostrar todos", "Tirar todos"] as const;

function product(id: string, name: string): ProductReadModel {
  return { id, name } as ProductReadModel;
}

function renderFree(onChange = vi.fn(), shown: string[] = []) {
  render(
    <>
      <p id={PLAN_NOTICE_ID}>{PLAN_NOTICE_TEXT}</p>
      <ProductsCard
        feedback={{ error: null, notice: null }}
        onChange={onChange}
        online
        pending={false}
        planBlocks
        products={[product("a", "Vestido")]}
        shown={new Set(shown)}
      />
    </>
  );
  return onChange;
}

describe("catálogo público no plano Free", () => {
  afterEach(cleanup);

  it("os botões desligados leem o aviso do plano, sem disabled, e o clique não chama a mutação", () => {
    const onChange = renderFree();
    for (const label of LABELS) {
      const button = screen.getByRole("button", { name: label });
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.hasAttribute("disabled")).toBe(false);
      expect(button.getAttribute("aria-describedby")).toBe(PLAN_NOTICE_ID);
      expect(
        document.getElementById(
          button.getAttribute("aria-describedby") ?? "sem-id"
        )?.textContent
      ).toBe(PLAN_NOTICE_TEXT);
      fireEvent.click(button);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it("com o catálogo fora do plano, o produto já escolhido ainda sai e Tirar todos ainda age", () => {
    const onChange = renderFree(vi.fn(), ["a"]);
    const remove = screen.getByRole("button", { name: "Tirar do catálogo" });
    expect(remove.hasAttribute("aria-disabled")).toBe(false);
    fireEvent.click(remove);
    fireEvent.click(screen.getByRole("button", { name: "Tirar todos" }));
    expect(onChange).toHaveBeenNthCalledWith(1, ["a"], false);
    expect(onChange).toHaveBeenNthCalledWith(2, ["a"], false);
  });

  it("sem conexão, os quatro botões leem a faixa e o clique não chama a mutação", () => {
    const onChange = vi.fn();
    render(
      <ProductsCard
        feedback={{ error: null, notice: null }}
        onChange={onChange}
        online={false}
        pending={false}
        planBlocks={false}
        products={[product("a", "Vestido"), product("b", "Blusa")]}
        shown={new Set(["a"])}
      />
    );
    for (const label of [...LABELS, "Tirar do catálogo"]) {
      const button = screen.getByRole("button", { name: label });
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.hasAttribute("disabled")).toBe(false);
      expect(button.getAttribute("aria-describedby")).toBe(
        "connection-required-text"
      );
      fireEvent.click(button);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it("o envio em andamento segue com disabled de verdade", () => {
    render(
      <ProductsCard
        feedback={{ error: null, notice: null }}
        onChange={vi.fn()}
        online
        pending
        planBlocks={false}
        products={[product("a", "Vestido")]}
        shown={new Set()}
      />
    );
    expect(
      screen
        .getByRole("button", { name: "Mostrar no catálogo" })
        .hasAttribute("disabled")
    ).toBe(true);
  });
});
