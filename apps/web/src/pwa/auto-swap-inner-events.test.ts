// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreScrollAfterSwap, startAutoSwap } from "./auto-swap";
import { IDLE_MS, NO_PENDING_WORK, type SwapMoment } from "./update-model";

const MINUTE = 60 * 1000;

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function innerElement() {
  const element = document.createElement("div");
  document.body.append(element);
  return element;
}

describe("a person using a part of the screen", () => {
  it("is not idle while scrolling a list of its own, whose scroll does not bubble", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "performance"],
    });
    const asked: SwapMoment[] = [];
    startAutoSwap(
      {
        getSnapshot: () => ({
          current: null,
          pending: {
            build: null,
            firstSeenAt: 0,
            kind: "waiting",
            urgent: false,
          },
          swapping: false,
          work: NO_PENDING_WORK,
        }),
        subscribe: () => () => undefined,
        trySwap: (moment) => {
          asked.push(moment);
          return Promise.resolve(false);
        },
      },
      {
        addDocumentListener: (type, listener, options) =>
          document.addEventListener(type, listener, options),
        addWindowListener: (type, listener, options) =>
          window.addEventListener(type, listener, options),
        clearTimeout: (timer) => clearTimeout(timer),
        now: () => performance.now(),
        setTimeout: (run, ms) => setTimeout(run, ms),
        subscribeGuard: () => () => undefined,
        visibility: () => "visible",
      }
    );
    const list = innerElement();

    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    list.dispatchEvent(new Event("scroll"));
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(asked).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(asked).toEqual(["idle"]);
  });
});

describe("the scroll being brought back after a swap", () => {
  let scrollTo: ReturnType<typeof vi.fn>;
  let frames: (() => void)[] = [];

  const nextFrame = () => {
    for (const run of frames.splice(0)) {
      run();
    }
  };

  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date(2026, 11, 5, 9, 0, 0).getTime(),
      toFake: ["Date"],
    });
    frames = [];
    scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
      frames.push(run);
      return frames.length;
    });
    window.history.replaceState({ polarisSwapScroll: { x: 0, y: 700 } }, "");
  });

  it.each(["keydown", "pointerdown", "touchstart", "wheel"])(
    "gives up on a %s that the part of the screen keeps to itself",
    (type) => {
      restoreScrollAfterSwap();
      nextFrame();
      expect(scrollTo).toHaveBeenCalledTimes(1);
      const menu = innerElement();
      menu.addEventListener(type, (event) => event.stopPropagation());

      menu.dispatchEvent(new Event(type, { bubbles: true }));
      nextFrame();

      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(frames).toHaveLength(0);
    }
  );
});
