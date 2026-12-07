import { describe, expect, it } from "vitest";
import { holdSyncLeadership } from "./sync-leader";

/** A lock manager that never grants: it only counts how many times the lock was asked for. */
function silentLocks() {
  const asked: { signal: AbortSignal }[] = [];
  return {
    asked,
    request: (_name: string, options: { signal: AbortSignal }) => {
      asked.push({ signal: options.signal });
      return new Promise<unknown>(() => undefined);
    },
  };
}

/** The page: `canLead` is true and the listener of changes is kept, to be called by hand. */
function visiblePage() {
  const listeners: (() => void)[] = [];
  return {
    canLead: () => true,
    change: () => {
      for (const listener of listeners) {
        listener();
      }
    },
    onChange: (listener: () => void) => {
      listeners.push(listener);
      return () => undefined;
    },
  };
}

describe("a tab that is already asking for the lock of the store", () => {
  it("does not ask again when the page reports another change", () => {
    const locks = silentLocks();
    const page = visiblePage();
    holdSyncLeadership({ ...page, locks, name: "sync" });

    page.change();
    page.change();

    expect(locks.asked).toHaveLength(1);
  });
});

describe("a tab that stopped", () => {
  it("does not ask for the lock again when a late change of the page arrives", () => {
    const locks = silentLocks();
    const page = visiblePage();
    const leadership = holdSyncLeadership({ ...page, locks, name: "sync" });

    leadership.stop();
    page.change();

    expect(locks.asked).toHaveLength(1);
    expect(locks.asked[0]?.signal.aborted).toBe(true);
  });
});
