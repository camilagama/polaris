// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { AttentionItem } from "./attention";
import {
  AttentionPanel,
  type AttentionSettled,
  commandButtonId,
} from "./attention-panel";

const itemWith = (
  commandId: string,
  actions: AttentionItem["actions"]
): AttentionItem => ({
  actions,
  blocksQueue: true,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId,
  detail: "O estoque do Polaris não cobre esta venda.",
  kind: "sale",
  redone: false,
  title: `Venda ${commandId.slice(-3)}`,
});

const ID = "0199c2d0-0000-7000-8000-000000000301";
const BOTH = itemWith(ID, ["resubmit", "discard"]);
const ONLY_DISCARD = itemWith(ID, ["discard"]);
const NO_ACTION = itemWith(ID, []);

const settledResubmit: AttentionSettled = {
  buttonId: commandButtonId(BOTH, "resubmit"),
  commandId: ID,
  failed: false,
};

const handlers = {
  onDiscard: () => undefined,
  onResubmit: () => undefined,
  onSignInAgain: () => undefined,
};

const byId = (id: string) => document.getElementById(id) as HTMLButtonElement;

const lostFocusOn = (pressed: HTMLElement) => {
  pressed.focus();
  expect(document.activeElement).toBe(pressed);
};

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("o foco quando o botão apertado some e o cartão fica", () => {
  it("vai para o primeiro botão ligado do cartão", () => {
    const { rerender } = render(
      <AttentionPanel
        {...handlers}
        summary={{ items: [BOTH], waitingBehind: 0 }}
      />
    );
    lostFocusOn(byId(settledResubmit.buttonId));

    rerender(
      <AttentionPanel
        {...handlers}
        settled={settledResubmit}
        summary={{ items: [ONLY_DISCARD], waitingBehind: 0 }}
      />
    );

    expect(document.getElementById(settledResubmit.buttonId)).toBeNull();
    expect(document.activeElement).toBe(
      byId(commandButtonId(ONLY_DISCARD, "discard"))
    );
  });

  it("não vai para um item de mesmo comando que está fora do painel", () => {
    const outside = document.createElement("ul");
    const outsideCard = document.createElement("li");
    outsideCard.dataset.commandId = ID;
    const outsideButton = document.createElement("button");
    outsideButton.id = "attention-fora-do-painel";
    outsideCard.append(outsideButton);
    outside.append(outsideCard);
    document.body.append(outside);

    const panel = document.createElement("div");
    document.body.append(panel);
    const { rerender } = render(
      <AttentionPanel
        {...handlers}
        summary={{ items: [BOTH], waitingBehind: 0 }}
      />,
      { container: panel }
    );
    lostFocusOn(byId(settledResubmit.buttonId));

    rerender(
      <AttentionPanel
        {...handlers}
        settled={settledResubmit}
        summary={{ items: [ONLY_DISCARD], waitingBehind: 0 }}
      />
    );

    expect(document.activeElement).not.toBe(outsideButton);
    expect(document.activeElement).toBe(
      byId(commandButtonId(ONLY_DISCARD, "discard"))
    );
  });

  it("vai para o título quando todos os botões do cartão estão desligados", () => {
    const { container, rerender } = render(
      <AttentionPanel
        {...handlers}
        summary={{ items: [BOTH], waitingBehind: 0 }}
      />
    );
    lostFocusOn(byId(settledResubmit.buttonId));
    for (const button of container.querySelectorAll("button")) {
      if (button.id !== settledResubmit.buttonId) {
        button.disabled = true;
      }
    }

    rerender(
      <AttentionPanel
        {...handlers}
        settled={settledResubmit}
        summary={{ items: [NO_ACTION], waitingBehind: 0 }}
      />
    );

    expect(container.querySelector("button:not(:disabled)")).toBeNull();
    expect(document.activeElement).toBe(container.querySelector("h1"));
  });

  it("vai para qualquer botão ligado do cartão quando o primeiro é o único que sumiu", () => {
    const { rerender } = render(
      <AttentionPanel
        {...handlers}
        summary={{ items: [BOTH], waitingBehind: 0 }}
      />
    );
    lostFocusOn(byId(settledResubmit.buttonId));

    rerender(
      <AttentionPanel
        {...handlers}
        settled={settledResubmit}
        summary={{ items: [NO_ACTION], waitingBehind: 0 }}
      />
    );

    expect(document.activeElement).toBe(
      document.querySelector('button[aria-label^="Detalhes de"]')
    );
  });
});
