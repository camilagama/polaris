// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type HeatmapDay, SalesHeatmap } from "./sales-heatmap";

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

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 123,
    parentRef: { current: null },
    resize: () => undefined,
    width: 420,
  }),
}));

const motion = vi.hoisted(() => ({ level: "full" }));
vi.mock("../../lib/motion-level", () => ({
  useMotionLevel: () => motion.level,
}));

const FRAME_MS = 32;
/** The entrance of the map as a whole. */
const ENTRANCE_MS = 1600;
/** The fade of one cell. */
const CELL_MS = 450;
/** The longest tween that settles a cell once the entrance is over, with a frame to spare. */
const SETTLE_MS = 250;
/** The widest map of the Início: 26 weeks. */
const DAYS: HeatmapDay[] = Array.from({ length: 26 * 7 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 3, 26 + index)).toISOString().slice(0, 10),
  known: true,
  level: ((index % 4) + 1) as HeatmapDay["level"],
}));

interface Shown {
  days?: readonly HeatmapDay[];
  focus?: number | null;
  still?: boolean;
}

const mounted: (() => void)[] = [];

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  motion.level = "full";
});

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  // the frames left pending run out, so the next map finds the animation loop free
  await pass(ENTRANCE_MS * 2);
});

/** Passes frame by frame from `at` to `until`, telling the time before and after each one. */
async function everyFrame(
  at: number,
  until: number,
  frame: { before?: (at: number) => void; after: (at: number) => void }
): Promise<void> {
  if (at >= until) {
    return;
  }
  frame.before?.(at);
  await pass(FRAME_MS);
  frame.after(at + FRAME_MS);
  await everyFrame(at + FRAME_MS, until, frame);
}

function mount(first: Shown = {}) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = ({ days = DAYS, focus = null, still = false }: Shown) =>
    act(() => {
      root.render(
        createElement(SalesHeatmap, {
          cell: 12,
          days,
          focus,
          gap: 3,
          onRead: () => undefined,
          still,
          tip: null,
          today: days.length - 1,
        })
      );
    });
  show(first);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const cells = () => [
    ...host.querySelectorAll<SVGRectElement>("rect[style*='cursor: pointer']"),
  ];
  const opacities = () => cells().map((cell) => Number(cell.style.opacity));
  const hover = (index: number) =>
    act(() => {
      cells()[index]?.dispatchEvent(
        new PointerEvent("pointerover", { bubbles: true })
      );
    });
  return { hover, opacities, show };
}

// 182 cells animate frame by frame: slow on a busy machine
const SLOW = { timeout: 30_000 };

describe("the entrance of the sales heatmap with full motion", SLOW, () => {
  it("brings the cells in one after another, all of them drawn within the entrance", async () => {
    const map = mount();
    const drawnAt: (number | undefined)[] = DAYS.map(() => undefined);
    await everyFrame(0, ENTRANCE_MS, {
      after: (at) => {
        for (const [index, opacity] of map.opacities().entries()) {
          if (opacity === 1) {
            drawnAt[index] ??= at;
          }
        }
      },
    });
    const ends = drawnAt.filter((at) => at !== undefined);
    expect(ends).toHaveLength(DAYS.length);
    // the first cell takes its own fade and no more: it does not last as long as the block
    expect(Math.min(...ends)).toBeGreaterThanOrEqual(CELL_MS - FRAME_MS);
    expect(Math.min(...ends)).toBeLessThan(CELL_MS + 100);
    expect(Math.max(...ends) - Math.min(...ends)).toBeGreaterThan(300);
    expect(new Set(ends).size).toBeGreaterThan(8);
  });

  it("goes on from where it was when the day read changes and the pointer passes", async () => {
    const map = mount();
    await pass(600);
    let before = map.opacities();
    expect(before.some((opacity) => opacity < 1)).toBe(true);
    await everyFrame(600, ENTRANCE_MS + SETTLE_MS, {
      before: (at) => {
        if (at < 900) {
          const day = (at - 600) / FRAME_MS;
          map.show({ focus: Math.floor(day) });
          map.hover(Math.floor(day) + 30);
        }
      },
      after: () => {
        const now = map.opacities();
        expect(
          now.filter((opacity, index) => opacity < (before[index] ?? 0))
        ).toEqual([]);
        before = now;
      },
    });
    expect(before).toEqual(DAYS.map(() => 1));
  });

  it("does not come in again after a new reading, another day read or the pointer", async () => {
    const map = mount();
    await pass(ENTRANCE_MS + SETTLE_MS);
    const all = DAYS.map(() => 1);
    expect(map.opacities()).toEqual(all);
    const reread = DAYS.map((day, index) =>
      index === 5 ? { ...day, level: 4 as const } : day
    );
    map.show({ days: reread });
    await pass(FRAME_MS);
    expect(map.opacities()).toEqual(all);
    map.show({ days: reread, focus: 40 });
    await pass(FRAME_MS);
    expect(map.opacities()).toEqual(all);
    map.hover(80);
    await pass(FRAME_MS);
    expect(map.opacities()).toEqual(all);
  });
});

describe("the sales heatmap with no entrance", () => {
  it.each([
    { level: "none", name: "with reduced motion", still: false },
    { level: "essential", name: "on a phone", still: false },
    { level: "full", name: "drawn finished", still: true },
  ])("draws every cell in the first frame $name", async ({ level, still }) => {
    motion.level = level;
    const map = mount({ still });
    await pass(FRAME_MS);
    expect(map.opacities()).toEqual(DAYS.map(() => 1));
  });
});
