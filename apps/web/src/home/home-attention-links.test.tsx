// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  AttentionBlock,
  AttentionNotes,
  attentionLinesOf,
} from "./home-attention";

afterEach(() => {
  cleanup();
});

describe("Precisa de ação com várias linhas", () => {
  it("cada linha leva à tela onde o problema se resolve", () => {
    render(
      <AttentionBlock
        lines={attentionLinesOf({
          refused: 1,
          soldWithoutCost: 3,
          stock: {
            data: {
              unknownCost: { count: 2, more: false },
              withoutStock: { count: 4, more: false },
            },
            status: "ready",
          },
        })}
      />
    );
    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href"))
    ).toEqual([
      "/attention",
      "/inventory?filtro=sem-custo",
      "/inventory?filtro=sem-saldo",
    ]);
  });
});

describe("o conferir do estoque", () => {
  it("é anunciado a quem usa leitor de tela", () => {
    render(<AttentionNotes stock={{ status: "loading" }} />);
    expect(screen.getByRole("status").textContent).toBe(
      "Conferindo o estoque…"
    );
  });
});
