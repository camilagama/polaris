// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AttentionItem } from "./attention";
import {
  AttentionPanel,
  type AttentionSettled,
  commandButtonId,
} from "./attention-panel";

const itemWith = (commandId: string): AttentionItem => ({
  actions: ["resubmit", "discard"],
  blocksQueue: true,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId,
  detail: "O estoque do Polaris não cobre esta venda.",
  kind: "sale",
  redone: false,
  title: `Venda ${commandId.slice(-3)}`,
});

const FIRST = itemWith("0199c2d0-0000-7000-8000-000000000201");
const SECOND = itemWith("0199c2d0-0000-7000-8000-000000000202");
const summary = { items: [FIRST, SECOND], waitingBehind: 0 };

const settledFirst: AttentionSettled = {
  buttonId: commandButtonId(FIRST, "resubmit"),
  commandId: FIRST.commandId,
  failed: false,
};

const handlers = {
  onDiscard: () => undefined,
  onResubmit: () => undefined,
  onSignInAgain: () => undefined,
};

const byId = (id: string) => document.getElementById(id) as HTMLButtonElement;

afterEach(cleanup);

describe("o foco de um controle que ficou desligado ao fim de um comando", () => {
  it("volta ao botão apertado", () => {
    const { rerender } = render(
      <AttentionPanel {...handlers} summary={summary} />
    );
    const other = byId(commandButtonId(SECOND, "resubmit"));
    other.focus();
    expect(document.activeElement).toBe(other);

    rerender(
      <AttentionPanel
        {...handlers}
        busyCommandIds={new Set([SECOND.commandId])}
        settled={settledFirst}
        summary={summary}
      />
    );

    expect(other.disabled).toBe(true);
    expect(document.activeElement).toBe(byId(settledFirst.buttonId));
  });

  it("deixa o foco onde a pessoa o pôs quando o controle dela segue ligado", () => {
    const { rerender } = render(
      <AttentionPanel {...handlers} summary={summary} />
    );
    const other = byId(commandButtonId(SECOND, "resubmit"));
    other.focus();

    rerender(
      <AttentionPanel {...handlers} settled={settledFirst} summary={summary} />
    );

    expect(document.activeElement).toBe(other);
  });
});
