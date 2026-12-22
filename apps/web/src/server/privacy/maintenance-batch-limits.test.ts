import { describe, expect, it, vi } from "vitest";
import { runPrivacyMaintenance } from "./maintenance";

function client(
  overrides: Partial<Parameters<typeof runPrivacyMaintenance>[0]> = {}
) {
  return {
    countPurgesHeldBack: () => Promise.resolve(0),
    countStalledOrganizationPurges: (_attempts: number, _hours: number) =>
      Promise.resolve(0),
    expireCancellationFeedback: (_limit: number) => Promise.resolve(0),
    finalizeExpiredClosures: (_limit: number) => Promise.resolve(0),
    recordClosureNotices: (_limit: number) =>
      Promise.resolve({
        organizations: 0,
        overdue: 0,
        recorded: 0,
        skipped: 0,
      }),
    scheduleClosedOrganizationPurges: (_limit: number) =>
      Promise.resolve({ overdue: 0, scheduled: 0, scheduledLastDay: 0 }),
    ...overrides,
  };
}

describe("the size of the batches of the privacy maintenance", () => {
  it("closes expired closures 100 at a time and makes at most 10 calls in a run", async () => {
    let asked = 0;
    const finalizeExpiredClosures = vi.fn((_limit: number) => {
      asked += 1;
      return Promise.resolve(asked <= 11 ? 100 : 0);
    });

    const report = await runPrivacyMaintenance(
      client({ finalizeExpiredClosures }),
      { autoPurgeEnabled: false }
    );

    expect(finalizeExpiredClosures).toHaveBeenCalledTimes(10);
    for (const call of finalizeExpiredClosures.mock.calls) {
      expect(call).toEqual([100]);
    }
    expect(report.closedOrganizations).toBe(1000);
  });

  it("does not ask again when a batch of 100 comes back short by one", async () => {
    const finalizeExpiredClosures = vi.fn((_limit: number) =>
      Promise.resolve(99)
    );

    const report = await runPrivacyMaintenance(
      client({ finalizeExpiredClosures }),
      { autoPurgeEnabled: false }
    );

    expect(finalizeExpiredClosures).toHaveBeenCalledTimes(1);
    expect(report.closedOrganizations).toBe(99);
  });

  it("deletes the reasons of cancelled renewals 500 at a time and makes at most 10 calls in a run", async () => {
    let asked = 0;
    const expireCancellationFeedback = vi.fn((_limit: number) => {
      asked += 1;
      return Promise.resolve(asked <= 11 ? 500 : 0);
    });

    const report = await runPrivacyMaintenance(
      client({ expireCancellationFeedback }),
      { autoPurgeEnabled: false }
    );

    expect(expireCancellationFeedback).toHaveBeenCalledTimes(10);
    for (const call of expireCancellationFeedback.mock.calls) {
      expect(call).toEqual([500]);
    }
    expect(report.cancellationFeedbackExpired).toBe(5000);
  });

  it("does not ask again when a batch of 500 reasons comes back short by one", async () => {
    const expireCancellationFeedback = vi.fn((_limit: number) =>
      Promise.resolve(499)
    );

    await runPrivacyMaintenance(client({ expireCancellationFeedback }), {
      autoPurgeEnabled: false,
    });

    expect(expireCancellationFeedback).toHaveBeenCalledTimes(1);
  });
});
