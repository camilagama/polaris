// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDelayedTooltipData } from "./use-delayed-tooltip-data";

interface Day {
  title: string;
}

const FRIDAY: Day = { title: "Sexta, 23/10" };
const SATURDAY: Day = { title: "Sábado, 24/10" };

/** The panel over the map, asked for as the rhythm map of the Início asks for it on a desktop with full motion. */
function Panel({ day }: { day: Day | null }) {
  const shown = useDelayedTooltipData(day, 0, undefined);
  return shown ? createElement("div", { role: "tooltip" }, shown.title) : null;
}

const mounted: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.useRealTimers();
});

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return {
    /** The day under the pointer, `null` once it is over none. */
    point(day: Day | null) {
      act(() => {
        root.render(createElement(Panel, { day }));
      });
    },
    read: () => host.querySelector("[role='tooltip']")?.textContent ?? null,
  };
}

function wait(milliseconds: number) {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

describe("the panel of the day under the pointer", () => {
  it("stays for 120 ms after the pointer leaves the day, then goes", () => {
    const { point, read } = mount();
    point(FRIDAY);
    point(null);
    expect(read()).toBe(FRIDAY.title);
    wait(119);
    expect(read()).toBe(FRIDAY.title);
    wait(1);
    expect(read()).toBeNull();
  });

  it("does not go while the pointer rests on the day", () => {
    const { point, read } = mount();
    point(FRIDAY);
    wait(1000);
    expect(read()).toBe(FRIDAY.title);
  });

  it("does not blink when the pointer crosses the gap to the next day", () => {
    const { point, read } = mount();
    point(FRIDAY);
    point(null);
    wait(50);
    expect(read()).toBe(FRIDAY.title);
    point(SATURDAY);
    expect(read()).toBe(SATURDAY.title);
    // the 120 ms counted from leaving the first day end here
    wait(70);
    expect(read()).toBe(SATURDAY.title);
  });
});
