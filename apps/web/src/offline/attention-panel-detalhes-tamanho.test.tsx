// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AttentionItem } from "./attention";
import { AttentionPanel } from "./attention-panel";

const none = () => undefined;
const refused: AttentionItem = {
  actions: ["resubmit", "discard"],
  blocksQueue: true,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId: "0199c2d0-0000-7000-8000-000000000101",
  detail: "O estoque do Polaris não cobre esta venda.",
  kind: "sale",
  redone: false,
  title: "Venda de 2 itens",
};

afterEach(cleanup);

function renderPanel() {
  render(
    <AttentionPanel
      onDiscard={none}
      onResubmit={none}
      onSignInAgain={none}
      summary={{ items: [refused], waitingBehind: 0 }}
    />
  );
}

describe("o botão Detalhes do cartão de Pendências", () => {
  it("é de texto no tamanho pequeno, como Mais detalhes e Ver taxas e prazo", () => {
    renderPanel();
    const details = screen.getByRole("button", {
      name: "Detalhes de Venda de 2 itens",
    });
    expect(details.classList.contains("h-ctl-sm")).toBe(true);
    expect(details.classList.contains("h-ctl-md")).toBe(false);
  });

  it("continua com o nome e abre o código", () => {
    renderPanel();
    const details = screen.getByRole("button", {
      name: "Detalhes de Venda de 2 itens",
    });
    expect(details.textContent).toBe("Detalhes");
    fireEvent.click(details);
    expect(screen.getByText("Código: insufficient_stock")).toBeTruthy();
  });
});
