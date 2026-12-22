import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OfflineRuntime } from "./offline-runtime";

const leaveTo = vi.fn();
vi.mock("./leave-browser", () => ({ leaveTo }));

const { leaveSessionOver } = await import("./session-over");

const SIGN_IN = "/entrar?motivo=sessao&voltar=/sales";

function runtimeDropping(drop: () => Promise<void>) {
  const dropSessionCopy = vi.fn(drop);
  return {
    dropSessionCopy,
    runtime: { dropSessionCopy } as unknown as OfflineRuntime,
  };
}

describe("leaving a session that is already over, with a runtime", () => {
  beforeEach(() => {
    leaveTo.mockReset();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("drops the copy that needs the session and leaves only once it is dropped", async () => {
    let finish: () => void = () => undefined;
    const { dropSessionCopy, runtime } = runtimeDropping(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );

    leaveSessionOver(runtime, "/sales");
    await vi.advanceTimersByTimeAsync(0);

    expect(dropSessionCopy).toHaveBeenCalledTimes(1);
    expect(leaveTo).not.toHaveBeenCalled();

    finish();
    await vi.advanceTimersByTimeAsync(0);

    expect(leaveTo).toHaveBeenCalledExactlyOnceWith(SIGN_IN);
  });

  it("does not trap the person on a drop that never answers: leaves after 5 s", async () => {
    const { runtime } = runtimeDropping(
      () => new Promise<void>(() => undefined)
    );

    leaveSessionOver(runtime, "/sales");
    await vi.advanceTimersByTimeAsync(4999);

    expect(leaveTo).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(leaveTo).toHaveBeenCalledExactlyOnceWith(SIGN_IN);
  });

  it("leaves anyway when dropping the copy fails", async () => {
    const { runtime } = runtimeDropping(() =>
      Promise.reject(new Error("store_unavailable"))
    );

    leaveSessionOver(runtime, "/sales");
    await vi.advanceTimersByTimeAsync(0);

    expect(leaveTo).toHaveBeenCalledExactlyOnceWith(SIGN_IN);
  });
});
