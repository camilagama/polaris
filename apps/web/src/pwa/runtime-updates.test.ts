// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkForUpdatesRegularly, startUpdates } from "./runtime";
import { IDLE_MS } from "./update-model";
import type { UpdateStore } from "./update-store";

const NOW = Date.parse("2026-10-28T15:00:00.000Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

let visibility: DocumentVisibilityState;

function showPage(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  visibility = "visible";
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

/** A store with a build waiting: it records every moment the page asks it to swap. */
function waitingStore() {
  const attach = vi.fn(() => Promise.resolve());
  const trySwap = vi.fn(() => Promise.resolve(false));
  const store = {
    attach,
    getSnapshot: () => ({ pending: {} }),
    subscribe: () => () => undefined,
    trySwap,
  } as unknown as UpdateStore;
  const registration = {
    addEventListener: () => undefined,
    installing: null,
    removeEventListener: () => undefined,
    waiting: null,
  };
  startUpdates(store, registration);
  const moments = () => trySwap.mock.calls.map((call: unknown[]) => call[0]);
  return { attach, moments, registration };
}

describe("the swaps of the running page", () => {
  it("attaches the registration to the store", () => {
    const { attach, registration } = waitingStore();

    expect(attach).toHaveBeenCalledWith(registration);
  });

  it("asks to swap when the tab is hidden", () => {
    const { moments } = waitingStore();

    showPage("hidden");

    expect(moments()).toEqual(["hidden"]);
  });

  it("asks to swap on the return after a while away", async () => {
    const { moments } = waitingStore();

    showPage("hidden");
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    showPage("visible");

    expect(moments()).toEqual(["hidden", "return"]);
  });

  it("asks to swap an idle tab only after the whole quiet time since the last touch", async () => {
    const { moments } = waitingStore();

    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    window.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1);
    expect(moments()).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    expect(moments()).toEqual(["idle"]);
  });

  it("asks again when what held the swap may have changed", async () => {
    const { moments } = waitingStore();
    showPage("hidden");
    await vi.advanceTimersByTimeAsync(0);
    const field = document.createElement("textarea");
    document.body.append(field);

    field.dispatchEvent(new Event("input", { bubbles: true }));

    expect(moments()).toEqual(["hidden", "hidden"]);
  });
});

describe("the check for a new build", () => {
  function watched() {
    const update = vi.fn(() => Promise.resolve());
    checkForUpdatesRegularly({ update });
    return update;
  }

  it("looks when the person comes back to the app, not when they leave", () => {
    const update = watched();
    expect(update).not.toHaveBeenCalled();

    showPage("hidden");
    expect(update).not.toHaveBeenCalled();

    showPage("visible");
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("looks every hour while the app stays open", async () => {
    const update = watched();

    await vi.advanceTimersByTimeAsync(HOUR - 1);
    expect(update).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(update).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(update).toHaveBeenCalledTimes(2);
  });
});
