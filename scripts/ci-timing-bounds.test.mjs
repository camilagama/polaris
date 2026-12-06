import { describe, expect, it } from "vitest";
import {
  BUDGET_FACTOR,
  billedMinutes,
  overBudget,
  renderMarkdown,
  splitJob,
  summarize,
} from "./ci-timing.mjs";

const at = (offsetSeconds) =>
  new Date(Date.UTC(2026, 0, 1, 12, 0, 0) + offsetSeconds * 1000).toISOString();

/** A job with no steps: all of it is execution, from `start` to `end` seconds after the run was created. */
const simple = (name, { start = 0, end, conclusion = "success" }) => ({
  completed_at: end === null ? null : at(end),
  conclusion,
  created_at: at(0),
  name,
  started_at: start === null ? null : at(start),
  steps: [],
});

const entry = (id, ...jobs) => ({
  jobs,
  run: { id, run_started_at: at(0) },
});

describe("a job that has not finished or never started", () => {
  const running = simple("Checks", { end: null });
  const neverStarted = simple("Checks", { end: 300, start: null });

  it("has no split", () => {
    expect(splitJob(running)).toBeNull();
    expect(splitJob(neverStarted)).toBeNull();
  });

  it("is billed for no minute", () => {
    expect(billedMinutes(running)).toBe(0);
    expect(billedMinutes(neverStarted)).toBe(0);
  });
});

describe("summarize: the minutes billed per run", () => {
  const result = summarize([
    entry(1, simple("Checks", { end: 120 }), simple("Other", { end: 61 })),
    entry(2, simple("Checks", { end: 600 })),
  ]);

  it("adds the minutes of the jobs of each run, and takes p50 and p95 over the runs", () => {
    expect(result.minutesPerRun.n).toBe(2);
    expect(result.minutesPerRun.p50).toBe(7);
    expect(result.minutesPerRun.p95).toBeCloseTo(9.7, 5);
  });

  it("writes them in the report line, in minutes with a decimal comma", () => {
    expect(renderMarkdown({ pull_request: result })).toContain(
      "Minutos faturados por execução: p50 7,0, p95 9,7."
    );
  });
});

describe("renderMarkdown: sections that only exist when there is something to show", () => {
  const gates = (name, start, end) => simple(name, { end, start });
  const withDatabase = summarize([
    entry(
      1,
      simple("Checks", { end: 100 }),
      gates("PostgreSQL 18 gates", 10, 310)
    ),
  ]);
  const withoutDatabase = summarize([entry(1, simple("Checks", { end: 100 }))]);

  it("leaves out the PostgreSQL wall when no run had a PostgreSQL job", () => {
    expect(renderMarkdown({ pull_request: withoutDatabase })).not.toContain(
      "Parede dos gates de PostgreSQL"
    );
    expect(renderMarkdown({ pull_request: withDatabase })).toContain(
      "Parede dos gates de PostgreSQL"
    );
  });

  it("leaves out the table of shards of a job that has no shard", () => {
    expect(renderMarkdown({ pull_request: withoutDatabase })).not.toContain(
      "Shards de"
    );
  });

  it("lists the shards in numeric order, 2/10 before 10/10", () => {
    const shards = Array.from({ length: 10 }, (_, index) =>
      simple(`Browser gate (shard ${index + 1}/10)`, { end: 100 })
    );
    const [gate] = summarize([entry(1, ...shards)]).jobs;

    expect(gate.shards.map((item) => item.shard)).toEqual(
      Array.from({ length: 10 }, (_, index) => `${index + 1}/10`)
    );
  });
});

describe("overBudget: exactly at the limit", () => {
  // 13 minutes of budget: the limit is 13 * 60 / 1.3 = 600 s, exact in floating point
  const budgets = new Map([["Checks", 13]]);
  const limit = (13 * 60) / BUDGET_FACTOR;

  it("has the limit it is tested against", () => {
    expect(limit).toBe(600);
  });

  it("does not count a run that took exactly the limit as a slow run", () => {
    const entries = [
      entry(1, simple("Checks", { end: limit + 1 })),
      entry(2, simple("Checks", { end: limit })),
      entry(3, simple("Checks", { end: limit })),
    ];

    expect(overBudget(entries, budgets)).toEqual([]);
  });

  it("does not flag a p95 that is exactly the limit, even with two slow runs", () => {
    // 31 runs: p95 is halfway between the 29th (500 s) and the 30th (700 s) in order, and the two slowest are over
    const durations = [...Array.from({ length: 29 }, () => 500), 700, 700];
    const entries = durations.map((end, index) =>
      entry(index + 1, simple("Checks", { end }))
    );

    expect(overBudget(entries, budgets)).toEqual([]);
  });

  it("flags the same sample once the slow runs are slower", () => {
    const durations = [...Array.from({ length: 29 }, () => 500), 705, 705];
    const entries = durations.map((end, index) =>
      entry(index + 1, simple("Checks", { end }))
    );

    expect(overBudget(entries, budgets)).toHaveLength(1);
  });
});
