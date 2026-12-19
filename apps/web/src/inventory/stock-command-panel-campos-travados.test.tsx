// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StockCommandPanel } from "./stock-command-panel";
import { PANEL_OPEN_REASON, PANEL_OPEN_REASON_ID } from "./stock-row-actions";
import type { StockTarget } from "./stock-target";

vi.mock("../lib/orpc", () => ({ orpcClient: { inventory: {} } }));

const target: StockTarget = {
  archived: false,
  movingAverageCost: "12.000000",
  productName: "Camiseta Polaris",
  quantity: 26,
  variantId: "variant-1",
  variantText: "Azul / M",
  version: 3,
};

const noop = () => undefined;
/** The label carries the "Opcional" mark after the word. */
const NOTE_LABEL = /^Observação/;

afterEach(cleanup);

function open(action: "count" | "write_off", from: StockTarget = target) {
  return render(
    <StockCommandPanel
      action={action}
      onBalance={noop}
      onClose={noop}
      onReloadList={noop}
      organizationId="org-1"
      standalone={false}
      target={from}
      today="2026-11-03"
    />
  );
}

/** The fieldset that holds the fields of the movement, and whether it is off. */
function fieldsetOff(container: HTMLElement): boolean {
  const fieldset = container.querySelector("fieldset");
  if (fieldset === null) {
    throw new Error("the movement has no fieldset");
  }
  return fieldset.disabled;
}

/** The controls the fieldset does not switch off by itself: the day button and the note are told by the panel. */
function toldOff(labels: (string | RegExp)[]): boolean[] {
  return labels.map((label) =>
    screen.getByLabelText(label).hasAttribute("disabled")
  );
}

describe("os campos do painel de movimento", () => {
  it("ficam ligados quando há o que mexer: o Revisar sem aviso de desligado", () => {
    const { container } = open("write_off");
    expect(fieldsetOff(container)).toBe(false);
    expect(toldOff([NOTE_LABEL, "Data"])).toEqual([false, false]);
    const review = screen.getByRole("button", { name: "Revisar" });
    expect(review.getAttribute("aria-disabled")).toBeNull();
    expect(review.getAttribute("aria-describedby")).toBeNull();
  });

  it("numa variante sem saldo a baixa fica desligada, e o Revisar diz que está desligado e aponta o aviso", () => {
    const { container } = open("write_off", { ...target, quantity: 0 });
    expect(fieldsetOff(container)).toBe(true);
    expect(toldOff([NOTE_LABEL, "Data"])).toEqual([true, true]);
    const review = screen.getByRole("button", { name: "Revisar" });
    expect(review.getAttribute("aria-disabled")).toBe("true");
    const notice = document.getElementById(
      review.getAttribute("aria-describedby") ?? "missing"
    );
    expect(notice?.textContent).toContain("Não há saldo para baixar");
  });

  it("na revisão ficam desligados, com o número que a pessoa digitou ainda no campo", () => {
    const { container } = open("count");
    const counted = screen.getByLabelText(
      "Quantidade contada"
    ) as HTMLInputElement;
    expect(fieldsetOff(container)).toBe(false);
    expect(toldOff(["Data"])).toEqual([false]);
    fireEvent.change(counted, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Revisar" }));

    expect(
      screen.getByRole("region", { name: "Resumo da revisão" })
    ).toBeTruthy();
    expect(fieldsetOff(container)).toBe(true);
    expect(toldOff(["Data"])).toEqual([true]);
    expect(
      (screen.getByLabelText("Quantidade contada") as HTMLInputElement).value
    ).toBe("5");
  });
});

describe("o motivo de os botões da lista estarem desligados", () => {
  it("quebra com text-pretty, para nenhuma palavra ficar sozinha na última linha", () => {
    const { container } = open("write_off");
    const reason = container.querySelector(`#${PANEL_OPEN_REASON_ID}`);
    expect(reason?.textContent).toBe(PANEL_OPEN_REASON);
    expect(reason?.classList.contains("text-pretty")).toBe(true);
  });
});
