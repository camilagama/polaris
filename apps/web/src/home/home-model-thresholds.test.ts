import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  copyLine,
  copyStanding,
  FOCUS_REFRESH_MS,
  goalProjection,
  shouldRefreshOnReturn,
} from "./home-model";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("coming back to the tab re-reads the Início only after 5 minutes (§ 5.1)", () => {
  // A real clock reads about 1.7e12 ms: the difference of two instants is what counts, never their sum.
  const lastReadAt = Date.parse("2026-10-15T15:00:00.000Z");

  it("does not re-read within the 5 minutes, and does at exactly 5", () => {
    expect(FOCUS_REFRESH_MS).toBe(5 * MINUTE);
    expect(shouldRefreshOnReturn(lastReadAt, lastReadAt)).toBe(false);
    expect(shouldRefreshOnReturn(lastReadAt, lastReadAt + 30_000)).toBe(false);
    expect(shouldRefreshOnReturn(lastReadAt, lastReadAt + 299_999)).toBe(false);
    expect(shouldRefreshOnReturn(lastReadAt, lastReadAt + 300_000)).toBe(true);
    expect(shouldRefreshOnReturn(lastReadAt, lastReadAt + 2 * HOUR)).toBe(true);
  });
});

describe("how long a copy of the Início can be trusted (§ 7.2, AC-31)", () => {
  const READ = "2026-10-15T15:00:00.000Z";
  const ZONE = "America/Sao_Paulo";
  const readAt = Date.parse(READ);

  it("is out of date only after more than 24 h from its read", () => {
    expect(copyStanding(READ, READ, readAt + 24 * HOUR, ZONE).stale).toBe(
      false
    );
    expect(copyStanding(READ, READ, readAt + 24 * HOUR + 1, ZONE).stale).toBe(
      true
    );
  });

  it("takes a clock more than 5 minutes before the read as wrong, and 5 minutes exactly as right", () => {
    expect(copyStanding(READ, READ, readAt - 5 * MINUTE, ZONE)).toEqual({
      stale: false,
      todayShown: true,
    });
    expect(copyStanding(READ, READ, readAt - 5 * MINUTE - 1, ZONE)).toEqual({
      stale: true,
      todayShown: false,
    });
  });
});

describe("the line under the title of a copy with a date that cannot be read", () => {
  it("writes nothing, out of date or not", () => {
    expect(copyLine("not a date", "America/Sao_Paulo", false)).toBe("");
    expect(copyLine("not a date", "America/Sao_Paulo", true)).toBe("");
  });
});

type Daily = { date: string; netSales: string; salesCount: number }[];

/** Every day from `from` to `to`, with R$ 100,00 and 2 sales on the days between `2026-10-18` and `2026-10-24` and nothing on the others. */
function series(from: string, to: string): Daily {
  const days: Daily = [];
  for (
    let day = new Date(`${from}T00:00:00Z`);
    day <= new Date(`${to}T00:00:00Z`);
    day = new Date(day.getTime() + 86_400_000)
  ) {
    const date = day.toISOString().slice(0, 10);
    const sold = date >= "2026-10-18" && date <= "2026-10-24";
    days.push({
      date,
      netSales: sold ? "100.00" : "0.00",
      salesCount: sold ? 2 : 0,
    });
  }
  return days;
}

function goal(overrides: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id: "0199c2d0-0000-7000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org",
    paused: false,
    progress: {
      percent: "80.0",
      periodEnded: false,
      reached: false,
      value: "400.00",
    },
    settledAt: null,
    startsOn: "2026-10-01",
    status: "active",
    target: "500.00",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

describe("the day the rhythm crosses the target, when it is tomorrow", () => {
  const today = "2026-10-25";
  const known = {
    before: series("2026-09-01", "2026-09-30"),
    month: series("2026-10-01", "2026-10-31"),
  };

  it("says tomorrow, not the day after, when one more day of the rhythm is enough", () => {
    // 400,00 now + 100,00 for the 1st day after today = 500,00
    expect(goalProjection(goal({ target: "500.00" }), known, today)).toEqual({
      kind: "reaches",
      on: "26/10",
      onLastDay: false,
    });
    expect(goalProjection(goal({ target: "450.00" }), known, today)).toEqual({
      kind: "reaches",
      on: "26/10",
      onLastDay: false,
    });
  });

  it("says it is the last day when tomorrow is the last day of the goal", () => {
    expect(
      goalProjection(
        goal({ endsOn: "2026-10-26", target: "500.00" }),
        known,
        today
      )
    ).toEqual({ kind: "reaches", on: "26/10", onLastDay: true });
  });

  it("says tomorrow for a target counted in sales as well", () => {
    // 20 sales now + 2 for the 1st day after today = 22
    const count = goal({
      kind: "sale_count",
      progress: {
        percent: "83.3",
        periodEnded: false,
        reached: false,
        value: "20",
      },
      target: "22",
    });
    expect(goalProjection(count, known, today)).toEqual({
      kind: "reaches",
      on: "26/10",
      onLastDay: false,
    });
  });
});
