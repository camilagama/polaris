import { afterEach, describe, expect, it, vi } from "vitest";

const spies = vi.hoisted(() => ({
  clearSessionCaches: vi.fn(),
  subscribes: [] as ((listener: () => void) => () => void)[],
}));

vi.mock("./leave-browser", () => ({
  clearSessionCaches: spies.clearSessionCaches,
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useSyncExternalStore: <T>(
    subscribe: (listener: () => void) => () => void,
    getSnapshot: () => T
  ): T => {
    spies.subscribes.push(subscribe);
    return getSnapshot();
  },
}));

async function loadModule() {
  vi.resetModules();
  spies.subscribes.length = 0;
  const session = await import("./session-ended");
  session.useSessionOver();
  session.useSessionEndedHere();
  const [subscribeOver, subscribeEndedHere] = spies.subscribes;
  if (!(subscribeOver && subscribeEndedHere)) {
    throw new Error("um hook não passou o subscribe ao useSyncExternalStore");
  }
  return {
    ...session,
    subscribe: subscribeOver,
    subscribeEndedHere,
  };
}

describe("estado de módulo da sessão que acabou aqui", () => {
  afterEach(() => {
    spies.clearSessionCaches.mockReset();
    spies.subscribes.length = 0;
  });

  it("starts with nothing marked", async () => {
    const session = await loadModule();

    expect(session.isSessionOver()).toBe(false);
    expect(session.useSessionOver()).toBe(false);
    expect(session.useSessionEndedHere()).toBeNull();
  });

  it("tells each listener once, and a second mark does not tell again", async () => {
    const session = await loadModule();
    const first = vi.fn();
    const second = vi.fn();
    session.subscribe(first);
    session.subscribe(second);

    session.markSessionOver();
    session.markSessionOver();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(session.isSessionOver()).toBe(true);
  });

  it.each([true, false])(
    "keeps what happened when the session ended here (keptWork: %s) and tells the listeners",
    async (keptWork) => {
      const session = await loadModule();
      const listener = vi.fn();
      session.subscribe(listener);

      session.markSessionEndedHere({ keptWork });

      expect(session.isSessionOver()).toBe(true);
      expect(session.useSessionEndedHere()).toEqual({ keptWork });
      expect(session.useSessionOver()).toBe(true);
      expect(listener).toHaveBeenCalledTimes(1);
    }
  );

  it("tells the listeners that the session ended here even when it was already over", async () => {
    const session = await loadModule();
    session.markSessionOver();
    const listener = vi.fn();
    session.subscribe(listener);

    session.markSessionEndedHere({ keptWork: true });

    expect(session.useSessionEndedHere()).toEqual({ keptWork: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("never goes back to nothing marked once the session ended here", async () => {
    const session = await loadModule();
    const listener = vi.fn();
    session.markSessionEndedHere({ keptWork: true });
    session.subscribe(listener);

    session.markSessionOver();

    expect(session.useSessionEndedHere()).toEqual({ keptWork: true });
    expect(session.isSessionOver()).toBe(true);
    expect(listener).not.toHaveBeenCalled();
  });

  it("a refusal alone makes the session over without saying it ended here", async () => {
    const session = await loadModule();

    session.markSessionOver();

    expect(session.useSessionOver()).toBe(true);
    expect(session.useSessionEndedHere()).toBeNull();
  });

  it("endSessionHere clears the session caches once, then marks the session over", async () => {
    const session = await loadModule();
    const order: string[] = [];
    spies.clearSessionCaches.mockImplementation(() => {
      order.push("caches");
    });
    session.subscribe(() => {
      order.push("over");
    });

    session.endSessionHere();

    expect(spies.clearSessionCaches).toHaveBeenCalledTimes(1);
    expect(session.isSessionOver()).toBe(true);
    expect(order).toEqual(["caches", "over"]);
  });

  it("the function a subscription gives back removes only that listener", async () => {
    const session = await loadModule();
    const removed = vi.fn();
    const kept = vi.fn();
    const unsubscribe = session.subscribe(removed);
    session.subscribe(kept);

    unsubscribe();
    session.markSessionOver();

    expect(removed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["useSessionOver", "subscribe"],
    ["useSessionEndedHere", "subscribeEndedHere"],
  ] as const)(
    "the subscription %s hands to React listens to the same marks and can be removed",
    async (_hook, key) => {
      const session = await loadModule();
      const removed = vi.fn();
      const kept = vi.fn();
      const unsubscribe = session[key](removed);
      session[key](kept);

      unsubscribe();
      session.markSessionEndedHere({ keptWork: false });

      expect(removed).not.toHaveBeenCalled();
      expect(kept).toHaveBeenCalledTimes(1);
    }
  );
});
