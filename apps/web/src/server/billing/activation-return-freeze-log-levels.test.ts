import { logger } from "@polaris/observability/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runActivationReturnFreeze } from "./activation-return-freeze";

afterEach(() => {
  vi.restoreAllMocks();
});

function silencedLogger() {
  return {
    debug: vi.spyOn(logger, "debug").mockImplementation(() => undefined),
    error: vi.spyOn(logger, "error").mockImplementation(() => undefined),
    info: vi.spyOn(logger, "info").mockImplementation(() => undefined),
    warn: vi.spyOn(logger, "warn").mockImplementation(() => undefined),
  };
}

describe("the level of the hourly freezing's log", () => {
  it("a run that froze weeks writes one info line with the counts and nothing else", async () => {
    const logs = silencedLogger();

    await runActivationReturnFreeze({
      freezeActivationReturns: () =>
        Promise.resolve({ frozen: 2, suppressed: 1 }),
    });

    expect(logs.info).toHaveBeenCalledExactlyOnceWith(
      "activation_return_freeze_complete",
      { frozen: 2, outcome: "success", suppressed: 1 }
    );
    expect(logs.debug).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it("a failure is an error line, the one the alert reads, and no success line", async () => {
    const logs = silencedLogger();
    const failure = Object.assign(new Error("denied"), { code: "42501" });

    await expect(
      runActivationReturnFreeze({
        freezeActivationReturns: () => Promise.reject(failure),
      })
    ).rejects.toBe(failure);

    expect(logs.error).toHaveBeenCalledExactlyOnceWith(
      "activation_return_freeze_failed",
      expect.objectContaining({ outcome: "failure" })
    );
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.info).not.toHaveBeenCalled();
  });
});
