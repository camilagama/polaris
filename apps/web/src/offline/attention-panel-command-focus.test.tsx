// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { RETRY_TEXT } from "../lib/retry-text";
import type { AttentionItem } from "./attention";
import {
  AttentionPanel,
  type AttentionSettled,
  commandButtonId,
} from "./attention-panel";

const none = () => undefined;
const handlers = {
  onDiscard: none,
  onResubmit: none,
  onSignInAgain: none,
};

const itemWith = (actions: AttentionItem["actions"]): AttentionItem => ({
  actions,
  blocksQueue: true,
  cause: "authorization_revoked",
  code: "authorization_revoked",
  commandId: "0199c2d0-0000-7000-8000-000000000101",
  detail: "Seu acesso mudou antes do envio.",
  kind: "sale",
  redone: false,
  title: "Venda de 2 itens",
});

const settledOf = (
  item: AttentionItem,
  kind: "redo" | "resubmit",
  failed: boolean
): AttentionSettled => ({
  buttonId: commandButtonId(item, kind),
  commandId: item.commandId,
  failed,
});

const button = (name: string) => screen.getByRole("button", { name });

// a browser puts the focus on the body when the pressed button is disabled while its command runs
function dropFocus() {
  act(() => (document.activeElement as HTMLElement).blur());
  expect(document.activeElement).toBe(document.body);
}

afterEach(cleanup);

describe("o foco depois de reenviar, quando o cartão fica sem aviso", () => {
  it.each([
    [["sign_in_again", "retry"], RETRY_TEXT],
    [
      ["redo_sale", "resubmit_without_profile", "discard"],
      "Reenviar sem forma de receber",
    ],
  ] as const)(
    "com %j, volta ao botão apertado e não à primeira ação do cartão",
    (actions, label) => {
      const item = itemWith([...actions]);
      const summary = { items: [item], waitingBehind: 0 };
      const { rerender } = render(
        <AttentionPanel {...handlers} summary={summary} />
      );
      act(() => button(label).focus());
      dropFocus();

      rerender(
        <AttentionPanel
          {...handlers}
          settled={settledOf(item, "resubmit", false)}
          summary={summary}
        />
      );

      expect(document.activeElement).toBe(button(label));
    }
  );
});

describe("o foco quando o comando falha", () => {
  it("sai do botão apertado, mesmo que ele ainda o tenha, para o motivo no cartão", () => {
    const item = itemWith(["resubmit", "discard"]);
    const summary = { items: [item], waitingBehind: 0 };
    const { rerender } = render(
      <AttentionPanel {...handlers} summary={summary} />
    );
    act(() => button("Reenviar venda").focus());

    rerender(
      <AttentionPanel
        {...handlers}
        error={{ commandId: item.commandId, message: "Não foi possível." }}
        settled={settledOf(item, "resubmit", true)}
        summary={summary}
      />
    );

    expect(document.activeElement).toBe(screen.getByRole("alert"));
    expect(document.activeElement?.textContent).toContain("Não foi possível.");
  });

  it("o motivo do refazer pode receber o foco", () => {
    const item = itemWith(["redo_sale", "discard"]);
    const summary = { items: [item], waitingBehind: 0 };
    const { rerender } = render(
      <AttentionPanel {...handlers} summary={summary} />
    );
    act(() => button("Refazer esta venda").focus());
    dropFocus();

    rerender(
      <AttentionPanel
        {...handlers}
        redoProblem={{
          commandId: item.commandId,
          lines: [],
          message: "A venda não foi preenchida.",
        }}
        settled={settledOf(item, "redo", true)}
        summary={summary}
      />
    );

    const notice = screen.getByRole("alert");
    expect(document.activeElement).toBe(notice);
    // happy-dom focuses any element; a browser only focuses a div that has a tabindex
    expect(notice.getAttribute("tabindex")).toBe("-1");
  });
});

const RETRIED = itemWith(["resubmit", "discard"]);

function Owner({ version }: { version: number }) {
  const [settled, setSettled] = useState<AttentionSettled | null>(() =>
    settledOf(RETRIED, "resubmit", false)
  );
  const forget = useCallback(() => setSettled(null), []);
  return (
    <AttentionPanel
      {...handlers}
      onSettledHandled={forget}
      settled={settled}
      summary={{ items: [{ ...RETRIED }], waitingBehind: version }}
    />
  );
}

describe("o foco de um comando já encerrado", () => {
  it("é decidido uma vez: a releitura seguinte da fila não o puxa de volta", () => {
    const { rerender } = render(<Owner version={0} />);
    expect(document.activeElement).toBe(button("Reenviar venda"));
    dropFocus();

    rerender(<Owner version={1} />);

    expect(document.activeElement).toBe(document.body);
  });
});
