// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RETRY_TEXT } from "../lib/retry-text";
import type { AttentionItem } from "./attention";
import { AttentionPanel } from "./attention-panel";

const BLOCKS = "Trava a fila. O resto espera por ele.";
const none = () => undefined;

const itemWith = (overrides: Partial<AttentionItem>): AttentionItem => ({
  actions: ["discard"],
  blocksQueue: false,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId: "0199c2d0-0000-7000-8000-000000000101",
  detail: "O estoque do Polaris não cobre esta venda.",
  kind: "sale",
  redone: false,
  title: "Venda de 2 itens",
  ...overrides,
});

function show(items: AttentionItem[]) {
  render(
    <AttentionPanel
      onDiscard={none}
      onResubmit={none}
      onSignInAgain={none}
      summary={{ items, waitingBehind: 0 }}
    />
  );
}

afterEach(cleanup);

describe("o cartão que trava a fila", () => {
  it("é o único que diz que trava", () => {
    show([
      itemWith({ blocksQueue: true, title: "Venda que trava" }),
      itemWith({
        commandId: "0199c2d0-0000-7000-8000-000000000102",
        title: "Venda que não trava",
      }),
    ]);

    const [blocking, other] = screen.getAllByRole("listitem");
    expect(blocking?.textContent).toContain(BLOCKS);
    expect(other?.textContent).not.toContain(BLOCKS);
  });
});

describe("o peso das ações do cartão", () => {
  it.each([
    [["open_subscription", "retry"], RETRY_TEXT],
    [
      ["redo_sale", "resubmit_without_profile", "discard"],
      "Reenviar sem forma de receber",
    ],
  ] as const)(
    "com %j, a segunda ação não é um botão cheio como o caminho principal",
    (actions, label) => {
      show([itemWith({ actions: [...actions] })]);

      const second = screen.getByRole("button", { name: label });
      expect(second.classList.contains("bg-primary")).toBe(false);
    }
  );
});
