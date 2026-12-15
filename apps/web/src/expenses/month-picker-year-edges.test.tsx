// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MonthPicker } from "./month-picker";

/**
 * The arrows of the year inside the grid say, to a screen reader, that there is no year before 2000 (the floor of the
 * Data de competência) nor after 9999; in any year between them both arrows are free.
 */
const noop = () => undefined;
const MONTH_BUTTON = /Mês de competência/;

function openGridOf(month: string) {
  render(
    <MonthPicker
      currentMonth="2026-10"
      id="m"
      label="Mês de competência"
      month={month}
      onChange={noop}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: MONTH_BUTTON }));
  return {
    next: screen.getByRole("button", { name: "Próximo ano" }),
    previous: screen.getByRole("button", { name: "Ano anterior" }),
  };
}

afterEach(cleanup);

describe("MonthPicker: the arrows of the year at the edges", () => {
  it("marks the arrow back as unavailable in 2000, and only it", () => {
    const { next, previous } = openGridOf("2000-03");
    expect(previous.getAttribute("aria-disabled")).toBe("true");
    expect(next.getAttribute("aria-disabled")).toBeNull();
  });

  it("marks the arrow forward as unavailable in 9999, and only it", () => {
    const { next, previous } = openGridOf("9999-03");
    expect(next.getAttribute("aria-disabled")).toBe("true");
    expect(previous.getAttribute("aria-disabled")).toBeNull();
  });

  it("leaves both arrows free in the years between", () => {
    const { next, previous } = openGridOf("2026-03");
    expect(previous.getAttribute("aria-disabled")).toBeNull();
    expect(next.getAttribute("aria-disabled")).toBeNull();
  });
});
