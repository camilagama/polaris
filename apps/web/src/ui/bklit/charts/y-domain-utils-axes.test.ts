import { describe, expect, it } from "vitest";
import type { ChartPhase } from "./chart-phase";
import {
  computeYDomainsByAxis,
  resolveAnimatedYDestinationDomains,
  resolveTimeSeriesYDomain,
  type YDomain,
} from "./y-domain-utils";

/**
 * The domain of the vertical axis of a chart with its series: as the chart of the app asks for it, with no axis named,
 * and which of the two domains (the data's or the loading skeleton's) a drawn chart uses.
 */
const line = (dataKey: string) => ({
  dataKey,
  stroke: "var(--chart-5)",
  strokeWidth: 2,
});
const domainsOf = (data: Record<string, unknown>[], dataKeys: string[]) =>
  computeYDomainsByAxis({
    lines: dataKeys.map(line),
    resolveDomain: (keys) => resolveTimeSeriesYDomain(data, keys, undefined),
  });

describe("the vertical domain of a chart", () => {
  it("reaches the highest value of the second series, not only of the first", () => {
    expect(
      domainsOf(
        [{ drawn: 100, drawnSecondary: 900 }],
        ["drawn", "drawnSecondary"]
      )
    ).toEqual({ left: [0, 1000] });
  });

  it("ends on a round figure above the highest value", () => {
    expect(domainsOf([{ drawn: 1840 }], ["drawn"])).toEqual({
      left: [0, 2200],
    });
  });
});

describe("the domain a chart with its data on screen moves to", () => {
  const skeleton: Record<string, YDomain> = { left: [0, 100] };
  const data: Record<string, YDomain> = { left: [0, 2200] };

  it.each<ChartPhase>([
    "revealing",
    "ready",
  ])("is the data's while %s", (phase) => {
    expect(resolveAnimatedYDestinationDomains(phase, skeleton, data)).toBe(
      data
    );
  });
});
