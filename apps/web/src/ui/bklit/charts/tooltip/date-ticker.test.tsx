// @vitest-environment happy-dom
import { MotionConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateTicker } from "./date-ticker";

/**
 * The date written under the day read on a chart: what shows in the pill, with motion and without it.
 */

// before the imports: the animations keep the clock and the frames they find when they load
vi.hoisted(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T15:00:00.000Z"),
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
});

/** Longer than the roll of the date. */
const SETTLED_MS = 2000;
/** Two frames: enough to paint a jump, far too little for a roll to arrive. */
const PAINT_MS = 32;
/** The height of one date in the column that rolls. */
const LINE_PX = 24;
const MOVED = /translateY\((-?[\d.]+)px\)/;

const DAYS = ["31/10", "01/11", "02/11"];
/** A year and a day by month: the month of its ends repeats. */
const THIRTEEN_MONTHS = [
  "dez",
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

vi.setConfig({ testTimeout: 20_000 });

const mounted: (() => void)[] = [];

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  await pass(SETTLED_MS);
});

/** What a person reads in the pill: of each column, the date it has stopped on. */
function shown(host: HTMLElement) {
  const columns = new Set(
    [...host.querySelectorAll("[data-ticker-item]")].map(
      (item) => item.parentElement as HTMLElement
    )
  );
  return [...columns]
    .map((column) => {
      const offset = -Number(MOVED.exec(column.style.transform)?.[1] ?? 0);
      return offset % LINE_PX === 0
        ? (column.children[offset / LINE_PX]?.textContent ?? "")
        : "(between dates)";
    })
    .join(" ")
    .trim();
}

async function mount(
  reducedMotion: "always" | "never",
  labels: string[],
  currentIndex = 0
) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = (index: number, next: string[] = labels) =>
    act(() => {
      root.render(
        createElement(
          MotionConfig,
          { reducedMotion },
          createElement(DateTicker, {
            currentIndex: index,
            labels: next,
            visible: true,
          })
        )
      );
    });
  show(currentIndex);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await pass(SETTLED_MS);
  return { host, show };
}

describe("the date of the day read", () => {
  it("is written once", async () => {
    const { host } = await mount("never", DAYS);

    expect(shown(host)).toBe("31/10");
  });

  it("rolls to the date of another day, in the next month too", async () => {
    const { host, show } = await mount("never", DAYS);

    show(2);
    await pass(PAINT_MS);
    expect(shown(host)).not.toBe("02/11");
    await pass(SETTLED_MS);
    expect(shown(host)).toBe("02/11");

    show(1);
    await pass(SETTLED_MS);
    expect(shown(host)).toBe("01/11");
  });

  it("is there at once with reduced motion, with no roll", async () => {
    const { host, show } = await mount("always", DAYS);

    show(2);
    await pass(PAINT_MS);

    expect(shown(host)).toBe("02/11");
  });

  it("is still the right one after a period that repeats a month gives way to another", async () => {
    const { host, show } = await mount("always", THIRTEEN_MONTHS, 11);
    expect(shown(host)).toBe("nov");

    show(1, ["jan", "fev", "mar"]);
    await pass(PAINT_MS);

    expect(shown(host)).toBe("fev");
  });
});
