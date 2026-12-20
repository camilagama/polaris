import type { ScheduledJobClaim } from "@polaris/db/outbox-dispatch";
import {
  jobsOfLane,
  windowIndex,
} from "@polaris/domain/scheduling/scheduled-jobs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type JobHandler,
  type JobHandlers,
  runLane,
  type SchedulerStore,
} from "./runner";

/** What the database functions do, in memory: due once per window, a lease with a token, fenced outcomes. */
function memoryStore(clock: { now: Date }) {
  interface Row {
    coveredAt: Date | null;
    failures: number;
    leaseUntil: Date | null;
    startedAt: Date | null;
    token: string | null;
  }
  const rows = new Map<string, Row>();
  let counter = 0;
  const calls: string[] = [];
  const store: SchedulerStore = {
    claimScheduledJob(jobId, cadenceSeconds, leaseSeconds) {
      calls.push(`claim:${jobId}`);
      const row = rows.get(jobId) ?? {
        coveredAt: null,
        failures: 0,
        leaseUntil: null,
        startedAt: null,
        token: null,
      };
      rows.set(jobId, row);
      if (row.leaseUntil && row.leaseUntil > clock.now) {
        return Promise.resolve<ScheduledJobClaim>({ result: "busy" });
      }
      if (
        row.coveredAt &&
        windowIndex(row.coveredAt, cadenceSeconds) >=
          windowIndex(clock.now, cadenceSeconds)
      ) {
        return Promise.resolve<ScheduledJobClaim>({ result: "not_due" });
      }
      const recovered = row.token !== null;
      counter += 1;
      row.token = `token-${counter}`;
      row.startedAt = clock.now;
      row.leaseUntil = new Date(clock.now.getTime() + leaseSeconds * 1000);
      const missedWindows = row.coveredAt
        ? Math.max(
            0,
            windowIndex(clock.now, cadenceSeconds) -
              windowIndex(row.coveredAt, cadenceSeconds) -
              1
          )
        : 0;
      return Promise.resolve<ScheduledJobClaim>({
        missedWindows,
        recovered,
        result: "claimed",
        token: row.token,
      });
    },
    completeScheduledJob(jobId, token) {
      calls.push(`complete:${jobId}`);
      const row = rows.get(jobId);
      if (!row || row.token !== token) {
        return Promise.resolve(false);
      }
      row.coveredAt = row.startedAt;
      row.failures = 0;
      row.leaseUntil = null;
      row.token = null;
      return Promise.resolve(true);
    },
    releaseScheduledJob(jobId, token, outcome) {
      calls.push(`release:${jobId}:${outcome}`);
      const row = rows.get(jobId);
      if (!row || row.token !== token) {
        return Promise.resolve(false);
      }
      row.failures += outcome === "failed" ? 1 : 0;
      row.leaseUntil = null;
      row.token = null;
      return Promise.resolve(true);
    },
  };
  return { calls, rows, store };
}

const ok: JobHandler = () => Promise.resolve({ status: "completed" });

function handlersFor(
  lane: "maintenance" | "outbox",
  handler: JobHandler = ok
): JobHandlers {
  return Object.fromEntries(
    jobsOfLane(lane).map((id) => [id, vi.fn(handler)])
  ) as JobHandlers;
}

describe("a scheduler tick whose outcome could not be recorded", () => {
  let clock: { now: Date };
  beforeEach(() => {
    clock = { now: new Date("2026-10-18T13:17:00Z") };
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const tick = (
    lane: "maintenance" | "outbox",
    handlers: JobHandlers,
    store: SchedulerStore | null
  ) => runLane({ handlers, lane, now: () => clock.now.getTime(), store });

  it("does not fail the tick when a skipped run could not be released, and logs how it ended", async () => {
    const { store } = memoryStore(clock);
    vi.spyOn(store, "releaseScheduledJob").mockRejectedValue(
      new Error("write failed")
    );
    const handlers = handlersFor("outbox", () =>
      Promise.resolve({ reason: "not_configured", status: "skipped" })
    );

    await expect(tick("outbox", handlers, store)).resolves.toBeUndefined();

    expect(console.error).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "scheduled_job_record_failed",
        job: "outbox.dispatch",
        runOutcome: "skipped",
      })
    );
  });

  it("shows the job's own failure, not an aggregate with the database error, when the release also fails", async () => {
    const { store } = memoryStore(clock);
    const release = vi
      .spyOn(store, "releaseScheduledJob")
      .mockRejectedValue(new Error("write failed"));
    const failure = new Error("outbox_dispatch_incomplete");
    const handlers = handlersFor("outbox", () =>
      Promise.resolve({ failures: [failure], status: "failed" })
    );

    await expect(tick("outbox", handlers, store)).rejects.toBe(failure);

    expect(release).toHaveBeenCalledWith(
      "outbox.dispatch",
      "token-1",
      "failed"
    );
    expect(console.error).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "scheduled_job_record_failed",
        job: "outbox.dispatch",
        runOutcome: "failure",
      })
    );
  });

  it("warns with the failure as the run outcome when a failed run lost its lease", async () => {
    const { store } = memoryStore(clock);
    vi.spyOn(store, "releaseScheduledJob").mockResolvedValue(false);
    const failure = new Error("outbox_dispatch_incomplete");
    const handlers = handlersFor("outbox", () =>
      Promise.resolve({ failures: [failure], status: "failed" })
    );

    await expect(tick("outbox", handlers, store)).rejects.toBe(failure);

    expect(console.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "scheduled_job_lease_lost",
        job: "outbox.dispatch",
        runOutcome: "failure",
      })
    );
  });
});
