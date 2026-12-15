import { describe, expect, it } from "vitest";
import { type AutoSwapPage, startAutoSwap } from "./auto-swap";
import {
  IDLE_MS,
  NO_PENDING_WORK,
  RETURN_AFTER_MS,
  RETURN_WINDOW_MS,
  type SwapMoment,
} from "./update-model";
import type { PendingBuild, UpdateSnapshot } from "./update-store";

/** A page with a clock and a visibility driven by the test; it keeps every question the store was asked. */
function setup(options: { pending?: boolean } = {}) {
  let now = 0;
  let visibility: DocumentVisibilityState = "visible";
  const documentListeners = new Map<string, (() => void)[]>();
  const timers = new Map<number, { at: number; run: () => void }>();
  let nextTimer = 1;
  const guardListeners = new Set<() => void>();
  const storeListeners = new Set<() => void>();
  const asked: SwapMoment[] = [];
  const lasting: (() => boolean)[] = [];
  const pendingBuild: PendingBuild = {
    build: null,
    firstSeenAt: 0,
    kind: "waiting",
    urgent: false,
  };
  let snapshot: UpdateSnapshot = {
    current: null,
    pending: options.pending === false ? null : pendingBuild,
    swapping: false,
    work: NO_PENDING_WORK,
  };
  const page: AutoSwapPage = {
    addDocumentListener: (type, run) => {
      documentListeners.set(type, [
        ...(documentListeners.get(type) ?? []),
        run,
      ]);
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
      guardListeners.add(listener);
      return () => guardListeners.delete(listener);
    },
    visibility: () => visibility,
  };
  startAutoSwap(
    {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        storeListeners.add(listener);
        return () => storeListeners.delete(listener);
      },
      trySwap: (moment, lasts) => {
        asked.push(moment);
        lasting.push(lasts ?? (() => true));
        return Promise.resolve(false);
      },
    },
    page
  );
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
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
        // biome-ignore lint/performance/noAwaitInLoops: each timer settles before the next one runs
        await settle();
      }
      now = until;
    },
    asked,
    async becomes(next: DocumentVisibilityState) {
      visibility = next;
      for (const run of documentListeners.get("visibilitychange") ?? []) {
        run();
      }
      await settle();
    },
    lasting,
    async newBuild() {
      snapshot = { ...snapshot, pending: { ...pendingBuild } };
      for (const run of storeListeners) {
        run();
      }
      await settle();
    },
  };
}

describe("the way back, at the edge of its 30 s", () => {
  it("a build found exactly 30 s after the way back still goes in", async () => {
    const page = setup({ pending: false });
    await page.becomes("hidden");
    await page.advance(RETURN_AFTER_MS);
    await page.becomes("visible");
    await page.advance(RETURN_WINDOW_MS);
    await page.newBuild();
    expect(page.asked).toEqual(["return"]);
  });

  it("the question of the way back holds up to the 30 s and not 1 ms after", async () => {
    const page = setup();
    await page.becomes("hidden");
    await page.advance(RETURN_AFTER_MS);
    await page.becomes("visible");
    expect(page.asked).toEqual(["hidden", "return"]);
    const holds = page.lasting.at(-1);
    expect(holds?.()).toBe(true);
    await page.advance(RETURN_WINDOW_MS);
    expect(holds?.()).toBe(true);
    await page.advance(1);
    expect(holds?.()).toBe(false);
  });
});

describe("a swap asked in front of the person, with the tab sent to the background before the reload", () => {
  it("the question of the way back no longer holds once the tab is hidden again", async () => {
    const page = setup();
    await page.becomes("hidden");
    await page.advance(RETURN_AFTER_MS);
    await page.becomes("visible");
    const back = page.lasting.at(-1);
    expect(page.asked).toEqual(["hidden", "return"]);
    expect(back?.()).toBe(true);

    await page.becomes("hidden");

    expect(back?.()).toBe(false);
  });

  it("the question of the idle swap no longer holds once the tab is hidden", async () => {
    const page = setup();
    await page.advance(IDLE_MS);
    expect(page.asked).toEqual(["idle"]);
    const idle = page.lasting.at(0);
    expect(idle?.()).toBe(true);

    await page.becomes("hidden");

    expect(idle?.()).toBe(false);
  });
});
