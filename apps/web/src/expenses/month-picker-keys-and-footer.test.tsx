// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MonthPicker } from "./month-picker";

/**
 * What the grid of the month picker does beyond choosing with a click: the arrows of the year, "Este mês", the keys
 * of the grid and the ones that are not, and where the focus is when it is reopened before it has left.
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

const button = (name: string) => screen.getByRole("button", { name });

function openGrid({
  month = MONTH,
  onChange = () => undefined,
}: {
  month?: string;
  onChange?: (month: string) => void;
} = {}) {
  render(
    <MonthPicker
      currentMonth="2026-10"
      id="m"
      label="Mês de competência"
      month={month}
      onChange={onChange}
    />
  );
  const trigger = screen.getByRole("button", { name: MONTH_BUTTON });
  fireEvent.click(trigger);
  return trigger;
}

/** The frames in which the popup places its own initial focus. */
const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => resolve());
          });
        });
      })
  );

afterEach(cleanup);

describe("MonthPicker: the arrows of the year", () => {
  it.each([
    ["Ano anterior", "2025"],
    ["Próximo ano", "2027"],
  ])("%s shows the months of %s, and says the year", (name, year) => {
    openGrid();

    fireEvent.click(button(name));

    expect(
      screen.getByRole("group", { name: `Meses de ${year}` })
    ).toBeTruthy();
    const heading = screen.getByText(year);
    expect(heading.getAttribute("aria-live")).toBe("polite");
    expect(cell(`${year}-03`).getAttribute("tabindex")).toBe("0");
  });

  it("leaves the arrow forward free in the year before the last one", () => {
    openGrid({ month: "9998-03" });

    expect(button("Próximo ano").getAttribute("aria-disabled")).toBeNull();
  });
});

describe("MonthPicker: the month pressed", () => {
  it("stays the one on screen while the cursor moves over the others", () => {
    openGrid();

    fireEvent.keyDown(cell(MONTH), { key: "ArrowRight" });

    expect(cell(MONTH).getAttribute("aria-pressed")).toBe("true");
    expect(cell("2026-04").getAttribute("aria-pressed")).toBe("false");
  });
});

describe("MonthPicker: the keys", () => {
  it.each(["ArrowDown", "ArrowUp", "Home", "End", "PageDown"])(
    "keeps %s from also scrolling the page",
    (key) => {
      openGrid();

      expect(fireEvent.keyDown(cell(MONTH), { key })).toBe(false);
    }
  );

  it.each(["Tab", "Enter", " "])(
    "leaves the key '%s' to the browser, with the grid as it was",
    (key) => {
      openGrid();

      expect(fireEvent.keyDown(cell(MONTH), { key })).toBe(true);
      expect(cell(MONTH).getAttribute("tabindex")).toBe("0");
    }
  );
});

describe("MonthPicker: Este mês", () => {
  it("chooses the store's current month and closes the grid", async () => {
    const onChange = vi.fn();
    const trigger = openGrid({ onChange });

    fireEvent.click(button("Este mês"));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("2026-10");
    await waitFor(() =>
      expect(trigger.getAttribute("aria-expanded")).toBe("false")
    );
  });
});

describe("MonthPicker: the focus on a quick reopening", () => {
  it("is on the month on screen again when the popup is reopened while still leaving", async () => {
    const user = userEvent.setup();
    const trigger = openGrid();
    await settle();
    // the popup stays on the page while its exit animation runs, as in a browser
    const popup = screen.getByRole("dialog");
    Object.defineProperty(popup, "getAnimations", {
      configurable: true,
      value: () => [
        {
          finished: new Promise(() => undefined),
          pending: false,
          playState: "running",
        },
      ],
    });

    await user.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(popup.isConnected).toBe(true);
    await user.click(trigger);
    await settle();

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(cell(MONTH));
  });
});
