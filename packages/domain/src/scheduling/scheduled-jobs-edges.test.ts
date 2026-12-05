import { describe, expect, it } from "vitest";
import {
  laneOfCron,
  SCHEDULER_LANES,
  windowIndex,
  windowsMissed,
} from "./scheduled-jobs";

describe("the lane a cron expression belongs to", () => {
  it("finds the lane that declares the expression, and no lane for any other", () => {
    const laneIds = SCHEDULER_LANES.map((lane) => lane.id);
    expect(new Set(laneIds).size).toBe(laneIds.length);
    expect(laneIds).toEqual(expect.arrayContaining(["maintenance", "outbox"]));
    expect(laneOfCron("17 * * * *")?.id).toBe("maintenance");
    expect(laneOfCron("19 * * * *")?.id).toBe("outbox");
    expect(laneOfCron("0 0 * * *")).toBeUndefined();
    expect(laneOfCron(undefined)).toBeUndefined();
  });
});

describe("the cadence of a window, at its smallest", () => {
  it("takes a cadence of one second, and refuses zero when counting the windows missed", () => {
    expect(windowIndex(new Date(5500), 1)).toBe(5);
    expect(windowsMissed(new Date(2000), new Date(5000), 1)).toBe(2);
    expect(() => windowsMissed(new Date(2000), new Date(5000), 0)).toThrow(
      "invalid_cadence"
    );
  });
});
