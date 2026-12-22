import { describe, expect, it, vi } from "vitest";
import { holdSyncLeadership } from "./sync-leader";

async function flush() {
  for (let i = 0; i < 10; i += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each turn lets the next microtask run
    await Promise.resolve();
  }
}

/** A lock manager that hands each request to the test, which decides when it is granted; an abort rejects it, as the browser does. */
function manualLocks() {
  const requests: {
    grant: () => Promise<void>;
    signal: AbortSignal;
  }[] = [];
  return {
    request: (
      _name: string,
      options: { signal: AbortSignal },
      callback: () => Promise<void>
    ) =>
      new Promise<unknown>((_resolve, reject) => {
        requests.push({ grant: callback, signal: options.signal });
        options.signal.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError"))
        );
      }),
    requests,
  };
}

function switchablePage() {
  const listeners: (() => void)[] = [];
  const unsubscribe = vi.fn();
  const state = { canLead: true };
  return {
    canLead: () => state.canLead,
    onChange: (listener: () => void) => {
      listeners.push(listener);
      return unsubscribe;
    },
    set: (canLead: boolean) => {
      state.canLead = canLead;
      for (const listener of listeners) {
        listener();
      }
    },
    unsubscribe,
  };
}

describe("a lock granted just as the page was hidden", () => {
  it("is handed straight back and the tab does not lead", async () => {
    const locks = manualLocks();
    const page = switchablePage();
    const leadership = holdSyncLeadership({ ...page, locks, name: "sync" });

    page.set(false);
    let handedBack = false;
    const granted = locks.requests[0]?.grant();
    granted?.then(() => {
      handedBack = true;
    });
    await flush();

    expect(handedBack).toBe(true);
    expect(leadership.isLeader()).toBe(false);
  });
});

describe("a tab that hides and shows again before the abort is answered", () => {
  it("keeps the request it made last and does not ask a third time", async () => {
    const locks = manualLocks();
    const page = switchablePage();
    holdSyncLeadership({ ...page, locks, name: "sync" });

    page.set(false);
    page.set(true);
    await flush();
    page.set(true);

    expect(locks.requests).toHaveLength(2);
    expect(locks.requests[0]?.signal.aborted).toBe(true);
    expect(locks.requests[1]?.signal.aborted).toBe(false);
  });
});

describe("stopping the leadership", () => {
  it("stops listening to the page", () => {
    const locks = manualLocks();
    const page = switchablePage();
    const leadership = holdSyncLeadership({ ...page, locks, name: "sync" });

    leadership.stop();

    expect(page.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
