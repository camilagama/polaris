import { describe, expect, it } from "vitest";
import {
  CONTENDED_BELOW,
  missingByPage,
  ROUNDS_PER_PAGE,
  type Round,
  roundOf,
} from "./lighthouse-rounds.mjs";

const PAGE = "http://127.0.0.1:4382/";

const round = (file: string, benchmark: number): Round =>
  roundOf(file, {
    audits: {
      "cumulative-layout-shift": { numericValue: 0.05 },
      "largest-contentful-paint": { numericValue: 3000 },
      "resource-summary": {
        details: { items: [{ resourceType: "script", transferSize: 300_000 }] },
      },
      "total-blocking-time": { numericValue: 120 },
    },
    environment: { benchmarkIndex: benchmark },
    requestedUrl: PAGE,
  });

describe("a round that runs exactly at the bar of the run", () => {
  it("counts: the bar is the share of the fastest round, and a round on it is not contended", () => {
    const fastest = 2000;
    const bar = fastest * CONTENDED_BELOW;
    const rounds = [
      round("fast", fastest),
      round("on-the-bar", bar),
      round("just-under", bar - 1),
    ];

    expect(bar).toBe(1700);
    expect(missingByPage(rounds)).toEqual(
      new Map([[PAGE, ROUNDS_PER_PAGE - 2]])
    );
  });

  it("does not count a round one point under it", () => {
    const fastest = 2000;
    const rounds = [
      round("fast", fastest),
      round("just-under", fastest * CONTENDED_BELOW - 1),
    ];

    expect(missingByPage(rounds)).toEqual(
      new Map([[PAGE, ROUNDS_PER_PAGE - 1]])
    );
  });
});
