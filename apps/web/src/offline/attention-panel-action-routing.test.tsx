// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RETRY_TEXT } from "../lib/retry-text";
import type { AttentionAction, AttentionItem } from "./attention";
import { AttentionPanel, type RedoProblem } from "./attention-panel";

const itemWith = (actions: AttentionAction[]): AttentionItem => ({
  actions,
  blocksQueue: true,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId: "0199c2d0-0000-7000-8000-000000000201",
  detail: "O estoque do Polaris não cobre esta venda.",
  kind: "sale",
  redone: false,
  title: "Venda de 2 itens",
});

function setup(actions: AttentionAction[]) {
  const item = itemWith(actions);
  const handlers = {
    onDiscard: vi.fn(),
    onRedo: vi.fn(),
    onResubmit: vi.fn(),
    onSignInAgain: vi.fn(),
  };
  render(
    <AttentionPanel
      {...handlers}
      summary={{ items: [item], waitingBehind: 0 }}
    />
  );
  return { handlers, item };
}

afterEach(cleanup);

describe("what each button of a refused operation does", () => {
  it.each([
    ["resubmit", "Reenviar venda"],
    ["resubmit_without_profile", "Reenviar sem forma de receber"],
    ["retry", RETRY_TEXT],
  ] as const)(
    "%s sends the operation again, and does not start a sign-out",
    (action, label) => {
      const { handlers, item } = setup([action, "discard"]);

      fireEvent.click(screen.getByRole("button", { name: label }));

      expect(handlers.onResubmit).toHaveBeenCalledExactlyOnceWith(item);
      expect(handlers.onSignInAgain).not.toHaveBeenCalled();
      expect(handlers.onRedo).not.toHaveBeenCalled();
    }
  );

  it("redo_sale opens the sale again, and sends nothing", () => {
    const { handlers, item } = setup(["redo_sale", "discard"]);

    fireEvent.click(screen.getByRole("button", { name: "Refazer esta venda" }));

    expect(handlers.onRedo).toHaveBeenCalledExactlyOnceWith(item);
    expect(handlers.onResubmit).not.toHaveBeenCalled();
    expect(handlers.onSignInAgain).not.toHaveBeenCalled();
  });

  it("sign_in_again starts the sign-out, and sends nothing", () => {
    const { handlers, item } = setup(["sign_in_again"]);

    fireEvent.click(
      screen.getByRole("button", { name: "Sair e entrar de novo" })
    );

    expect(handlers.onSignInAgain).toHaveBeenCalledExactlyOnceWith(item);
    expect(handlers.onResubmit).not.toHaveBeenCalled();
    expect(handlers.onRedo).not.toHaveBeenCalled();
  });
});

describe("the way forward of a refused operation", () => {
  it.each([
    ["resubmit", "Reenviar venda"],
    ["resubmit_without_profile", "Reenviar sem forma de receber"],
    ["retry", RETRY_TEXT],
    ["redo_sale", "Refazer esta venda"],
  ] as const)(
    "%s, when it is the first action, is the filled button",
    (action, label) => {
      setup([action, "discard"]);

      const button = screen.getByRole("button", { name: label });
      expect(button.classList.contains("bg-primary")).toBe(true);
    }
  );

  it("sign_in_again, the first action of an account problem, is not the filled button", () => {
    setup(["sign_in_again"]);

    const button = screen.getByRole("button", {
      name: "Sair e entrar de novo",
    });
    expect(button.classList.contains("bg-primary")).toBe(false);
  });
});

describe("the alert of a redo that could not start", () => {
  const refused = itemWith(["redo_sale", "discard"]);

  function renderWith(lines: RedoProblem["lines"]) {
    render(
      <AttentionPanel
        onDiscard={vi.fn()}
        onRedo={vi.fn()}
        onResubmit={vi.fn()}
        onSignInAgain={vi.fn()}
        redoProblem={{
          commandId: refused.commandId,
          lines,
          message: "A venda não foi preenchida.",
        }}
        summary={{ items: [refused], waitingBehind: 0 }}
      />
    );
    return screen.getByRole("alert");
  }

  it("says only the message when no line stopped the form", () => {
    const alert = renderWith([]);

    expect(alert.textContent).toContain("A venda não foi preenchida.");
    expect(alert.querySelector("ul")).toBeNull();
  });

  it("lists the lines that stopped the form, one item each", () => {
    const alert = renderWith([
      { kind: "unavailable", label: "Item 1 (2 unidades a R$ 20,00)" },
    ]);

    const items = alert.querySelectorAll("li");
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain("Item 1 (2 unidades a R$ 20,00)");
  });
});
