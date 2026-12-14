import { describe, expect, it } from "vitest";
import { newGoalDraft, parseGoalTarget, validateGoalDraft } from "./goal-model";

const TODAY = "2028-12-31";

const draft = (startsOn: string, endsOn: string) => ({
  ...newGoalDraft("2026-10"),
  endsOn,
  startsOn,
  target: "10",
});

describe("goal edges a store owner types", () => {
  it("takes a count goal of exactly 1 sale, with or without zeros and spaces", () => {
    expect(parseGoalTarget("sale_count", "1")).toEqual({
      ok: true,
      value: "1",
    });
    expect(parseGoalTarget("sale_count", " 001 ")).toEqual({
      ok: true,
      value: "1",
    });
  });

  it("still refuses a count goal of 0 with the 'maior que zero' sentence", () => {
    expect(parseGoalTarget("sale_count", "0")).toEqual({
      error: "O valor da meta precisa ser maior que zero.",
      ok: false,
    });
  });

  it("takes a goal that starts on 2000-01-01 and refuses the day before", () => {
    const first = validateGoalDraft(draft("2000-01-01", "2000-01-31"), TODAY);
    expect(first.errors).toEqual({});
    expect(first.input).toMatchObject({ startsOn: "2000-01-01" });
    const before = validateGoalDraft(draft("1999-12-31", "2000-01-30"), TODAY);
    expect(before.errors.startsOn).toBe(
      "O início não pode ser anterior a 2000."
    );
    expect(before.input).toBeNull();
  });
});
