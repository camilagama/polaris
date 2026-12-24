// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_COST_TEXT_LENGTH,
  type StockAction,
  startStockCommand,
} from "./stock-command-model";
import { EditFields } from "./stock-panel-fields";
import type { StockTarget } from "./stock-target";

afterEach(cleanup);

const COST_LABEL = /^Custo de cada unidade/;
const DATE_NAME = /^Data,/;
/** The first load of the real calendar module is slow on a small machine. */
const SLOW_IMPORT = 10_000;
const TEST_TIMEOUT = 20_000;

const unknownCost: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "variant-1",
  variantText: "Azul / M",
  version: 3,
};

function show(action: StockAction, edits: Record<string, string> = {}) {
  const state = startStockCommand(action, unknownCost, "2026-11-03");
  const onChange = vi.fn();
  render(
    <EditFields
      disabled={false}
      errors={{}}
      onChange={onChange}
      prefix="t"
      state={{ ...state, draft: { ...state.draft, ...edits } as never }}
    />
  );
  return onChange;
}

describe("o campo de custo de cada unidade", () => {
  it.each(["cost", "count"] as const)(
    "em %s não aceita mais caracteres que o maior custo válido",
    (action) => {
      show(action);
      const field = screen.getByLabelText<HTMLInputElement>(COST_LABEL);
      expect(field.maxLength).toBe(MAX_COST_TEXT_LENGTH);
    }
  );
});

describe("o + da quantidade soma uma unidade", () => {
  it.each([
    ["count", "physicalQuantity", "8"],
    ["write_off", "quantity", "8"],
  ] as const)("em %s", (action, field, next) => {
    const onChange = show(action, { [field]: "7" });
    fireEvent.click(screen.getByRole("button", { name: "Mais uma unidade" }));
    expect(onChange).toHaveBeenCalledWith(field, next);
  });
});

describe("o calendário da data do movimento", () => {
  it(
    "não deixa escolher um dia depois de hoje",
    async () => {
      const user = userEvent.setup();
      const onChange = show("receive");
      await user.click(screen.getByRole("button", { name: DATE_NAME }));
      const day = (iso: string) =>
        document.querySelector<HTMLElement>(`button[data-day="${iso}"]`);
      await vi.waitFor(() => expect(day("2026-11-04")).not.toBeNull(), {
        timeout: SLOW_IMPORT,
      });
      expect(day("2026-11-04")?.getAttribute("aria-disabled")).toBe("true");
      expect(day("2026-11-03")?.getAttribute("aria-disabled")).not.toBe("true");
      await user.click(day("2026-11-04") as HTMLElement);
      expect(onChange).not.toHaveBeenCalled();
    },
    TEST_TIMEOUT
  );
});
