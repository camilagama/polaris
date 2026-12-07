// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTryConnection } from "./use-try-connection";

const mocks = vi.hoisted(() => ({ tryConnectionNow: vi.fn() }));

vi.mock("../lib/browser-connection", () => ({
  tryConnectionNow: () => mocks.tryConnectionNow(),
}));

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

beforeEach(() => {
  mocks.tryConnectionNow.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("useTryConnection", () => {
  it("tries once per click and shows trying while the attempt waits", async () => {
    const attempt = deferred();
    mocks.tryConnectionNow.mockReturnValue(attempt.promise);
    const { result } = renderHook(() => useTryConnection());
    expect(result.current.trying).toBe(false);

    act(() => result.current.tryNow());

    expect(mocks.tryConnectionNow).toHaveBeenCalledTimes(1);
    expect(result.current.trying).toBe(true);
    await act(async () => {
      attempt.resolve();
      await attempt.promise;
    });
  });

  it("does not try again on a second click while the first one waits", async () => {
    const attempt = deferred();
    mocks.tryConnectionNow.mockReturnValue(attempt.promise);
    const { result } = renderHook(() => useTryConnection());

    act(() => result.current.tryNow());
    act(() => result.current.tryNow());

    expect(mocks.tryConnectionNow).toHaveBeenCalledTimes(1);
    await act(async () => {
      attempt.resolve();
      await attempt.promise;
    });
  });

  it("goes back to not trying when the attempt resolves, and a new click tries again", async () => {
    const attempt = deferred();
    mocks.tryConnectionNow.mockReturnValue(attempt.promise);
    const { result } = renderHook(() => useTryConnection());
    act(() => result.current.tryNow());

    await act(async () => {
      attempt.resolve();
      await attempt.promise;
    });

    expect(result.current.trying).toBe(false);
    mocks.tryConnectionNow.mockResolvedValue(undefined);
    await act(async () => result.current.tryNow());
    expect(mocks.tryConnectionNow).toHaveBeenCalledTimes(2);
  });

  it("goes back to not trying when the attempt rejects", async () => {
    const attempt = deferred();
    mocks.tryConnectionNow.mockReturnValue(attempt.promise);
    let onRejection!: (reason: unknown) => void;
    const reached = new Promise<unknown>((resolve) => {
      onRejection = resolve;
      process.on("unhandledRejection", onRejection);
    });
    const { result } = renderHook(() => useTryConnection());
    act(() => result.current.tryNow());

    try {
      await act(async () => {
        attempt.reject(new Error("offline"));
        await reached;
      });

      expect(result.current.trying).toBe(false);
    } finally {
      process.off("unhandledRejection", onRejection);
    }
  });
});
