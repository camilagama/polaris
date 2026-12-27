// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttentionItem } from "./attention";

const hiding = vi.hoisted(() => ({ hidden: false }));

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [hiding.hidden, () => undefined],
}));

const { AttentionPanel } = await import("./attention-panel");

const COMMAND = "0199c2d0-0000-7000-8000-000000000101";
const SALE: AttentionItem = {
  actions: ["resubmit", "discard"],
  blocksQueue: true,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId: COMMAND,
  detail: "O estoque do Polaris não cobre esta venda.",
  kind: "sale",
  redone: false,
  title: "Venda de 1 item",
};
const none = () => undefined;

function saleItemsText(): string | null {
  render(
    <AttentionPanel
      onDiscard={none}
      onResubmit={none}
      onSignInAgain={none}
      saleLines={new Map([[COMMAND, [{ key: "0", text: "2 × Kit R$ 50,00" }]]])}
      summary={{ items: [SALE], waitingBehind: 0 }}
    />
  );
  return screen.getByRole("list", { name: "Itens desta venda" }).textContent;
}

beforeEach(() => {
  hiding.hidden = false;
});

afterEach(cleanup);

describe("os itens da venda recusada e o Esconder valores", () => {
  it("com os valores escondidos, o valor no nome do produto sai mascarado", () => {
    hiding.hidden = true;

    const text = saleItemsText();

    expect(text).toContain("2 × Kit ");
    expect(text).toContain("••••");
    expect(text).not.toContain("50,00");
  });

  it("com os valores à mostra, o nome aparece inteiro", () => {
    expect(saleItemsText()).toBe("2 × Kit R$ 50,00");
  });
});
