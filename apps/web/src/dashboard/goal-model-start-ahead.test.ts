import { describe, expect, it } from "vitest";
import { newGoalDraft, validateGoalDraft } from "./goal-model";

const TODAY = "2026-12-14";
const AHEAD_MESSAGE = "O início pode ser no máximo um ano à frente.";

const draft = (startsOn: string, endsOn: string) => ({
  ...newGoalDraft("2026-12"),
  endsOn,
  startsOn,
  target: "10",
});

describe("validateGoalDraft: início no máximo um ano à frente", () => {
  it("aceita o início em hoje + 366 dias", () => {
    const result = validateGoalDraft(draft("2027-12-15", "2028-01-14"), TODAY);
    expect(result.errors).toEqual({});
    expect(result.input).toMatchObject({ startsOn: "2027-12-15" });
  });

  it("recusa o início em hoje + 367 dias, no campo Período", () => {
    const result = validateGoalDraft(draft("2027-12-16", "2028-01-15"), TODAY);
    expect(result.errors).toEqual({ startsOn: AHEAD_MESSAGE });
    expect(result.input).toBeNull();
  });

  it("recusa a meta de janeiro de 2028 em 14/12/2026", () => {
    const result = validateGoalDraft(draft("2028-01-01", "2028-01-31"), TODAY);
    expect(result.errors.startsOn).toBe(AHEAD_MESSAGE);
  });

  it("segue recusando o início antes de 2000 e o período de mais de 366 dias", () => {
    expect(
      validateGoalDraft(draft("1999-12-31", "2000-01-30"), TODAY).errors
        .startsOn
    ).toBe("O início não pode ser anterior a 2000.");
    expect(
      validateGoalDraft(draft("2026-01-01", "2027-01-02"), TODAY).errors.endsOn
    ).toBe("O período não pode passar de 366 dias.");
  });
});
