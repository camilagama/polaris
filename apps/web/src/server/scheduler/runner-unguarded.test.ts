import { jobsOfLane } from "@polaris/domain/scheduling/scheduled-jobs";
import { describe, expect, it, vi } from "vitest";
import { type JobHandler, type JobHandlers, runLane } from "./runner";

/**
 * What a job is told when the tick has no state store (not provisioned, or local development): it runs unguarded,
 * with no window missed and no run taken over, as the crons did before the scheduler.
 */
describe("the run a job gets when the tick has no state store", () => {
  it("says no window was missed and no earlier run was taken over", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const completed: JobHandler = () =>
      Promise.resolve({ status: "completed" });
    const handlers = Object.fromEntries(
      jobsOfLane("maintenance").map((id) => [id, vi.fn(completed)])
    ) as JobHandlers;

    await runLane({ handlers, lane: "maintenance", store: null });

    for (const id of jobsOfLane("maintenance")) {
      expect(handlers[id]).toHaveBeenCalledTimes(1);
      expect(handlers[id]).toHaveBeenCalledWith({
        missedWindows: 0,
        recovered: false,
      });
    }
  });
});
