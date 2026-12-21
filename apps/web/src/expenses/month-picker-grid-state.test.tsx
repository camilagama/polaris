// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MonthPicker } from "./month-picker";

/**
 * The grid of the month picker of Despesas as a person with a keyboard or a screen reader meets it: closed until the
 * button is pressed, the month on screen pressed and the only one in the tab order, the focus on that month as the
 * grid opens, the arrow keys carrying the focus, the arrows of the year leaving it where it is, a choice closing
 * the grid, and a grid closed without a choice reopening on the month on screen.
 */
const MONTH_BUTTON = /Mês de competência/;
const MONTH = "2026-03";

const cell = (month: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(`[data-month="${month}"]`);
  if (found === null) {
    throw new Error(`no month ${month} in the grid`);
  }
  return found;
};

function renderPicker(onChange: (month: string) => void = () => undefined) {
  render(
    <MonthPicker
      currentMonth="2026-10"
      id="m"
      label="Mês de competência"
      month={MONTH}
      onChange={onChange}
    />
  );
  return screen.getByRole("button", { name: MONTH_BUTTON });
}

function openGrid(onChange?: (month: string) => void) {
  const trigger = renderPicker(onChange);
  fireEvent.click(trigger);
  return trigger;
}

afterEach(cleanup);

describe("MonthPicker: the grid", () => {
  it("is closed until the button is pressed", () => {
    const trigger = renderPicker();
    expect(document.querySelector("[data-month]")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);

    expect(cell(MONTH)).toBeTruthy();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("presses only the month on screen, and leaves only that one in the tab order", () => {
    openGrid();

    expect(cell(MONTH).getAttribute("aria-pressed")).toBe("true");
    expect(cell("2026-04").getAttribute("aria-pressed")).toBe("false");
    expect(cell("2026-01").getAttribute("aria-pressed")).toBe("false");
    expect(cell(MONTH).getAttribute("tabindex")).toBe("0");
    expect(cell("2026-04").getAttribute("tabindex")).toBe("-1");
    expect(cell("2026-12").getAttribute("tabindex")).toBe("-1");
  });

  it("puts the focus on the month on screen as it opens", () => {
    openGrid();
    expect(document.activeElement).toBe(cell(MONTH));
  });

  it("carries the focus, and the place in the tab order, with the arrow keys", () => {
    openGrid();

    fireEvent.keyDown(cell(MONTH), { key: "ArrowRight" });
    expect(document.activeElement).toBe(cell("2026-04"));
    expect(cell("2026-04").getAttribute("tabindex")).toBe("0");
    expect(cell(MONTH).getAttribute("tabindex")).toBe("-1");

    fireEvent.keyDown(cell("2026-04"), { key: "ArrowLeft" });
    fireEvent.keyDown(cell(MONTH), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(cell("2026-02"));
  });

  it("leaves the focus on the arrow of the year when it is pressed", () => {
    openGrid();
    const nextYear = screen.getByRole("button", { name: "Próximo ano" });
    nextYear.focus();

    fireEvent.click(nextYear);

    expect(document.activeElement).toBe(nextYear);
    expect(cell("2027-03").getAttribute("tabindex")).toBe("0");
  });

  it("brings the cursor back to the month on screen when the grid is closed without a choice and opened again", () => {
    const onChange = vi.fn();
    const trigger = openGrid(onChange);

    fireEvent.keyDown(cell(MONTH), { key: "ArrowRight" });
    fireEvent.keyDown(cell("2026-04"), { key: "ArrowRight" });
    expect(cell("2026-05").getAttribute("tabindex")).toBe("0");
    expect(cell(MONTH).getAttribute("tabindex")).toBe("-1");

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    expect(onChange).not.toHaveBeenCalled();
    expect(cell(MONTH).getAttribute("tabindex")).toBe("0");
    expect(cell("2026-05").getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(cell(MONTH));
  });

  it("closes on a choice and tells the screen only when the month is another one", async () => {
    const onChange = vi.fn();
    const trigger = openGrid(onChange);

    fireEvent.click(cell("2026-05"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("2026-05");
    await waitFor(() =>
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
    );

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(cell(MONTH));
    expect(onChange).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
    );
  });
});
