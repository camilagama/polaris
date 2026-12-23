import { describe, expect, it } from "vitest";
import { type AutoSwapPage, startAutoSwap } from "./auto-swap";
import {
  IDLE_MS,
  NO_PENDING_WORK,
  RETURN_AFTER_MS,
  type SwapMoment,
} from "./update-model";
import type { UpdateSnapshot } from "./update-store";

const MINUTE = 60 * 1000;

const WITH_A_BUILD_WAITING: UpdateSnapshot = {
  current: null,
  pending: { build: null, firstSeenAt: 0, kind: "waiting", urgent: false },
  swapping: false,
  work: NO_PENDING_WORK,
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A page with a clock and timers driven by the test; each question to the store waits until the test answers it. */
function setup(opened: DocumentVisibilityState = "visible") {
  let now = 0;
  let visibility = opened;
  const visibilityListeners: (() => void)[] = [];
  const guardListeners: (() => void)[] = [];
  const timers = new Map<number, { at: number; run: () => void }>();
  let nextTimer = 1;
  const asked: SwapMoment[] = [];
  const unanswered: ((swapped: boolean) => void)[] = [];
  const page: AutoSwapPage = {
    addDocumentListener: (_type, run) => {
      visibilityListeners.push(run);
    },
    addWindowListener: () => undefined,
    clearTimeout: (timer) => {
      timers.delete(timer as unknown as number);
    },
    now: () => now,
    setTimeout: (run, ms) => {
      const id = nextTimer;
      nextTimer += 1;
      timers.set(id, { at: now + ms, run });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    subscribeGuard: (listener) => {
      guardListeners.push(listener);
      return () => undefined;
    },
    visibility: () => visibility,
  };
  startAutoSwap(
    {
      getSnapshot: () => WITH_A_BUILD_WAITING,
      subscribe: () => () => undefined,
      trySwap: (moment) => {
        asked.push(moment);
        return new Promise<boolean>((resolve) => {
          unanswered.push(resolve);
        });
      },
    },
    page
  );
  /** The store answers "not now" to every question still open (not to the ones those answers lead to). */
  const answer = async () => {
    for (const resolve of unanswered.splice(0)) {
      resolve(false);
    }
    await settle();
  };
  return {
    async advance(ms: number) {
      const until = now + ms;
      for (;;) {
        const [due] = [...timers.entries()]
          .filter(([, timer]) => timer.at <= until)
          .sort(([, a], [, b]) => a.at - b.at);
        if (!due) {
          break;
        }
        timers.delete(due[0]);
        now = due[1].at;
        due[1].run();
        // biome-ignore lint/performance/noAwaitInLoops: each question is answered before the next timer runs
        await answer();
      }
      now = until;
    },
    answer,
    asked,
    becomes(next: DocumentVisibilityState) {
      visibility = next;
      for (const run of visibilityListeners) {
        run();
      }
    },
    guardChanged() {
      for (const run of guardListeners) {
        run();
      }
    },
  };
}

describe("what held the swap goes away while the store is still answering", () => {
  it("asks once more after the answer, and only once", async () => {
    const page = setup();
    page.becomes("hidden");
    page.guardChanged();
    expect(page.asked).toEqual(["hidden"]);

    await page.answer();
    expect(page.asked).toEqual(["hidden", "hidden"]);

    await page.answer();
    await page.answer();
    expect(page.asked).toEqual(["hidden", "hidden"]);
  });
});

describe("the clocks of the page", () => {
  it("a page opened in a background tab counts the time away: brought to the front later, it is a way back", async () => {
    const page = setup("hidden");
    await page.advance(RETURN_AFTER_MS);
    page.becomes("visible");
    expect(page.asked).toEqual(["return"]);
  });

  it("still swaps an idle tab after it spent a long while in the background", async () => {
    const page = setup();
    page.becomes("hidden");
    await page.answer();
    await page.advance(IDLE_MS);
    page.becomes("visible");
    await page.answer();
    page.asked.length = 0;

    await page.advance(IDLE_MS);

    expect(page.asked).toEqual(["idle"]);
  });

  it("starts the 15 min again when the person comes back, not from the last touch before leaving", async () => {
    const page = setup();
    page.becomes("hidden");
    await page.answer();
    await page.advance(14 * MINUTE);
    page.becomes("visible");
    await page.answer();
    page.asked.length = 0;

    await page.advance(IDLE_MS - 1);
    expect(page.asked).toEqual([]);

    await page.advance(1);
    expect(page.asked).toEqual(["idle"]);
  });
});
