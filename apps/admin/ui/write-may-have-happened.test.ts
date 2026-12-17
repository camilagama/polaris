import { describe, expect, it } from "vitest";
import { type ApiFailure, PROBLEM_TEXT, type Problem } from "./api";
import { writeMayHaveHappened } from "./refusal";

const MAY_HAVE_HAPPENED: Readonly<Record<Problem, boolean>> = {
  conflict: false,
  failed: true,
  forbidden: false,
  invalid: false,
  network: true,
  not_allowed: false,
  not_found: false,
  plan_catalog_incomplete: true,
  rate_limited: false,
  refused: false,
  session: false,
  unavailable: true,
};

describe("writeMayHaveHappened", () => {
  it("decides every Problem: a new value fails to type-check here until it is classified", () => {
    expect(Object.keys(MAY_HAVE_HAPPENED).sort()).toEqual(
      Object.keys(PROBLEM_TEXT).sort()
    );
  });

  it.each(Object.entries(MAY_HAVE_HAPPENED) as [Problem, boolean][])(
    "%s -> %s",
    (problem, doubt) => {
      expect(writeMayHaveHappened({ problem })).toBe(doubt);
      const failure: ApiFailure = { ok: false, problem };
      expect(writeMayHaveHappened(failure)).toBe(doubt);
    }
  );
});
