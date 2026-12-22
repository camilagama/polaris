import { logger } from "@polaris/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runActivationSweep } from "./activation-sweep";

const NOW = new Date("2026-11-12T13:17:00.000Z");
const report = { due: 0, expired: 0, seriesOff: 0, truncated: false };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function silencedLogger() {
  return {
    error: vi.spyOn(logger, "error").mockImplementation(() => undefined),
    info: vi.spyOn(logger, "info").mockImplementation(() => undefined),
    warn: vi.spyOn(logger, "warn").mockImplementation(() => undefined),
  };
}

describe("the clock of the hourly sweep", () => {
  it("without a clock given, sweeps at the present instant", async () => {
    silencedLogger();
    const sweepActivationSeries = vi.fn(() => Promise.resolve(report));

    await runActivationSweep(
      { ACTIVATION_EMAILS_ENABLED: "true" },
      { sweepActivationSeries }
    );

    expect(sweepActivationSeries).toHaveBeenCalledExactlyOnceWith({
      enabled: true,
      limit: 50,
      now: NOW,
    });
  });
});

describe("the failure line of the hourly sweep", () => {
  it.each([
    ["true", true],
    ["false", false],
  ])(
    "with the switch %s is one error line with the outcome and the switch as it was",
    async (value, seriesOn) => {
      const logs = silencedLogger();
      const failure = Object.assign(new Error("denied"), { code: "42501" });

      await expect(
        runActivationSweep(
          { ACTIVATION_EMAILS_ENABLED: value },
          { sweepActivationSeries: () => Promise.reject(failure) },
          NOW
        )
      ).rejects.toBe(failure);

      expect(logs.error).toHaveBeenCalledExactlyOnceWith(
        "activation_sweep_failed",
        expect.objectContaining({ outcome: "failure", seriesOn })
      );
      expect(logs.warn).not.toHaveBeenCalled();
      expect(logs.info).not.toHaveBeenCalled();
    }
  );
});
