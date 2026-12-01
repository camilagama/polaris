import type { ActivationReturnFreezeReport } from "@polaris/db/billing-store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runActivationReturnFreeze } from "./activation-return-freeze";

const ownerId = "0f8fad5b-d9cb-469f-a165-70867728950e";
const organizationId = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

function storeAnswering(report: ActivationReturnFreezeReport | Error) {
  const freezeActivationReturns = vi.fn(() =>
    report instanceof Error ? Promise.reject(report) : Promise.resolve(report)
  );
  return { freezeActivationReturns };
}

function captureLog() {
  const lines: string[] = [];
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(
        args
          .map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg)))
          .join(" ")
      );
    });
  }
  return lines;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the hourly freezing of the came-back measure", () => {
  it("asks the store once, answers its report and logs only the outcome and the counts", async () => {
    const lines = captureLog();
    const store = storeAnswering({ frozen: 2, suppressed: 1 });

    await expect(runActivationReturnFreeze(store)).resolves.toEqual({
      frozen: 2,
      suppressed: 1,
    });

    expect(store.freezeActivationReturns).toHaveBeenCalledExactlyOnceWith();
    const log = lines.join("\n");
    expect(log).toContain("activation_return_freeze_complete");
    expect(log).toContain('"frozen":2');
    expect(log).toContain('"suppressed":1');
    expect(log).not.toContain(ownerId);
    expect(log).not.toContain(organizationId);
  });

  it("a run with nothing due is a success with zero written, not a failure", async () => {
    const lines = captureLog();

    await expect(
      runActivationReturnFreeze(storeAnswering({ frozen: 0, suppressed: 0 }))
    ).resolves.toEqual({ frozen: 0, suppressed: 0 });

    expect(lines.join("\n")).toContain('"outcome":"success"');
  });

  it("a failure is logged with its class alone and thrown as it came, never answered as zero", async () => {
    const lines = captureLog();
    const failure = Object.assign(
      new Error(`permission denied for ${ownerId} ${organizationId}`),
      { code: "42501" }
    );

    await expect(
      runActivationReturnFreeze(storeAnswering(failure))
    ).rejects.toBe(failure);

    const log = lines.join("\n");
    expect(log).toContain("activation_return_freeze_failed");
    expect(log).toContain('"outcome":"failure"');
    expect(log).toContain("42501");
    expect(log).not.toContain(ownerId);
    expect(log).not.toContain(organizationId);
    expect(log).not.toContain("activation_return_freeze_complete");
  });
});
