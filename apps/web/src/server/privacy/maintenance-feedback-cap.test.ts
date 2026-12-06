import { describe, expect, it, vi } from "vitest";
import {
  CANCELLATION_FEEDBACK_EXPIRY_BATCH,
  CLOSURE_SWEEP_MAX_BATCHES,
  runPrivacyMaintenance,
} from "./maintenance";

/**
 * The deletion of the reasons of a cancelled renewal past their 12 months works a backlog off over several runs:
 * one run asks for at most `CLOSURE_SWEEP_MAX_BATCHES` batches, even when every batch comes back full. The client
 * is a stand-in that answers by hand; nothing here depends on the clock or the database.
 */
describe("the expiry of the reasons of a cancelled renewal", () => {
  it("stops at the batch cap when every batch comes back full, and counts only what was deleted", async () => {
    const expireCancellationFeedback = vi.fn((_limit: number) =>
      Promise.resolve(CANCELLATION_FEEDBACK_EXPIRY_BATCH)
    );

    const report = await runPrivacyMaintenance(
      {
        countPurgesHeldBack: () => Promise.resolve(0),
        countStalledOrganizationPurges: () => Promise.resolve(0),
        expireCancellationFeedback,
        finalizeExpiredClosures: () => Promise.resolve(0),
        recordClosureNotices: () =>
          Promise.resolve({
            organizations: 0,
            overdue: 0,
            recorded: 0,
            skipped: 0,
          }),
        scheduleClosedOrganizationPurges: () =>
          Promise.resolve({ overdue: 0, scheduled: 0, scheduledLastDay: 0 }),
      },
      { autoPurgeEnabled: false }
    );

    expect(expireCancellationFeedback).toHaveBeenCalledTimes(
      CLOSURE_SWEEP_MAX_BATCHES
    );
    expect(report.cancellationFeedbackExpired).toBe(
      CLOSURE_SWEEP_MAX_BATCHES * CANCELLATION_FEEDBACK_EXPIRY_BATCH
    );
  });
});
