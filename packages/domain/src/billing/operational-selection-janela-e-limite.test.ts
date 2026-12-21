import { describe, expect, it } from "vitest";
import {
  type DefaultCandidate,
  defaultSelection,
  operationalState,
} from "./operational-selection";

const since = new Date("2026-10-01T12:00:00.000Z");
const DAY = 86_400_000;
const SEVEN_DAYS = 604_800_000;

describe("the adaptation window, written as seven days", () => {
  const over = (now: Date) =>
    operationalState({ limit: 50, liveVariants: 51, now, plan: "free", since });

  it("ends exactly seven days after the episode began", () => {
    const windowEndsAt = new Date(since.getTime() + SEVEN_DAYS);

    expect(over(since).windowEndsAt).toEqual(windowEndsAt);
    expect(over(new Date(windowEndsAt.getTime() - 1)).phase).toBe("adapting");
    expect(over(windowEndsAt).phase).toBe("frozen");
  });
});

describe("the default selection with a limit that is not a count", () => {
  const candidate = (variantId: string, day: number): DefaultCandidate => ({
    archived: false,
    createdAt: new Date(since.getTime() + day * DAY),
    lastSoldAt: null,
    variantId,
  });

  it("keeps nothing for a negative limit, instead of all but the last", () => {
    const candidates = [
      candidate("a", 1),
      candidate("b", 2),
      candidate("c", 3),
    ];

    expect(defaultSelection(candidates, -1)).toEqual([]);
    expect(defaultSelection(candidates, 0)).toEqual([]);
    expect(defaultSelection(candidates, 2)).toEqual(["a", "b"]);
  });
});
