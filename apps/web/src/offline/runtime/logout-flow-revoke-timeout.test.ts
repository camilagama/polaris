import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type LogoutFlowDependencies, startLogout } from "./logout-flow";

const DEVICE_ID = "0199c2d0-0000-7000-8000-0000000000d1";
const NOW = Date.parse("2026-10-22T12:00:00.000Z");

function slowRevocation(
  answerAfterMs: number,
  signOut: () => Promise<void>
): LogoutFlowDependencies {
  return {
    device: {
      forget: () => undefined,
      id: DEVICE_ID,
      isOnline: () => true,
      revoke: () =>
        new Promise((resolve) => {
          setTimeout(
            () => resolve({ endedCurrentSession: true }),
            answerAfterMs
          );
        }),
    },
    leave: () => undefined,
    signOut,
    workspaces: [],
  };
}

describe("the time the revocation of the device is given", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("an answer that comes within the default 5 s still counts: it ended the session, so a failed sign-out is no error", async () => {
    const deps = slowRevocation(2000, () => Promise.reject(new Error("net")));
    const run = startLogout(deps);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await run).toEqual({ status: "signed_out" });
  });

  it("an answer after the 5 s counts for nothing: the sign-out is what has to end the session", async () => {
    const deps = slowRevocation(6000, () => Promise.reject(new Error("net")));
    const run = startLogout(deps);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await run).toEqual({ status: "sign_out_failed" });
  });

  it("a revocation that never answers is not taken as having ended the session", async () => {
    const leave = vi.fn();
    const deps: LogoutFlowDependencies = {
      device: {
        forget: () => undefined,
        id: DEVICE_ID,
        isOnline: () => true,
        revoke: () => new Promise(() => undefined),
        timeoutMs: 100,
      },
      leave,
      signOut: () => Promise.reject(new Error("net")),
      workspaces: [],
    };
    const run = startLogout(deps);
    await vi.advanceTimersByTimeAsync(100);
    expect(await run).toEqual({ status: "sign_out_failed" });
    expect(leave).not.toHaveBeenCalled();
  });
});
