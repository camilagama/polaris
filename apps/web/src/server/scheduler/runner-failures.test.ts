import { jobsOfLane } from "@polaris/domain/scheduling/scheduled-jobs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type JobHandler, type JobHandlers, runLane } from "./runner";

const completed: JobHandler = () => Promise.resolve({ status: "completed" });

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function maintenanceHandlers(first: JobHandler[]): JobHandlers {
  return Object.fromEntries(
    jobsOfLane("maintenance").map((id, index) => [
      id,
      first[index] ?? completed,
    ])
  ) as JobHandlers;
}

describe("the failures of a tick", () => {
  it("throws both when exactly two jobs fail", async () => {
    const one = new Error("one");
    const two = new Error("two");

    await expect(
      runLane({
        handlers: maintenanceHandlers([
          () => Promise.reject(one),
          () => Promise.reject(two),
        ]),
        lane: "maintenance",
        store: null,
      })
    ).rejects.toMatchObject({
      errors: [one, two],
      message: "scheduled_jobs_failed",
    });
  });

  it("counts every failure a job found in the line of its run", async () => {
    const [job] = jobsOfLane("maintenance");

    await expect(
      runLane({
        handlers: maintenanceHandlers([
          () =>
            Promise.resolve({
              failures: [
                new Error("one"),
                new Error("two"),
                new Error("three"),
              ],
              status: "failed",
            }),
        ]),
        lane: "maintenance",
        store: null,
      })
    ).rejects.toThrow("scheduled_jobs_failed");

    expect(console.info).not.toHaveBeenCalledWith(
      expect.objectContaining({ failures: 1 })
    );
    expect(console.error).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "scheduled_job_run",
        failures: 3,
        job,
      })
    );
  });
});
