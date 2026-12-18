import { describe, expect, it } from "vitest";
import {
  browserChunkGroups,
  isSharedChartModule,
  MOTION_MODULE,
} from "./precache-budget";

describe("browserChunkGroups", () => {
  it("lists motion and then the charts", () => {
    expect(browserChunkGroups().map((group) => group.name)).toEqual([
      "motion",
      "charts",
    ]);
  });

  it("gives motion priority 30 and the charts 25", () => {
    expect(browserChunkGroups().map((group) => group.priority)).toEqual([
      30, 25,
    ]);
  });

  it("leaves the dependencies of both groups out", () => {
    for (const group of browserChunkGroups()) {
      expect(group.includeDependenciesRecursively).toBe(false);
    }
  });

  it("matches motion by MOTION_MODULE and the charts by isSharedChartModule", () => {
    const tests = Object.fromEntries(
      browserChunkGroups().map((group) => [group.name, group.test])
    );
    expect(tests.motion).toBe(MOTION_MODULE);
    expect(tests.charts).toBe(isSharedChartModule);
  });

  it("has no field besides name, priority, test and includeDependenciesRecursively", () => {
    for (const group of browserChunkGroups()) {
      expect(Object.keys(group).sort()).toEqual([
        "includeDependenciesRecursively",
        "name",
        "priority",
        "test",
      ]);
    }
  });

  it("hands out a new array of new groups on every call", () => {
    const first = browserChunkGroups();
    const second = browserChunkGroups();
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
    first.forEach((group, index) => {
      expect(group).not.toBe(second[index]);
    });
  });
});
