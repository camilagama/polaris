import { describe, expect, it } from "vitest";
import { InvalidGoalError, MAX_GOAL_NAME_LENGTH, normalizeGoal } from "./goal";

const today = "2026-10-14";
const emoji = "😀";

const base = {
  endsOn: "2026-10-31",
  kind: "net_sales",
  startsOn: "2026-10-01",
  target: "1000",
};

describe("the goal name limit counts code points", () => {
  it("accepts a name of exactly the limit made of characters outside the BMP", () => {
    const name = emoji.repeat(MAX_GOAL_NAME_LENGTH);
    expect(name.length).toBe(MAX_GOAL_NAME_LENGTH * 2);
    expect(normalizeGoal({ ...base, name }, today).name).toBe(name);
  });

  it("refuses one code point past the limit", () => {
    const name = emoji.repeat(MAX_GOAL_NAME_LENGTH + 1);
    expect(() => normalizeGoal({ ...base, name }, today)).toThrow(
      InvalidGoalError
    );
  });

  it("counts the name after trimming the spaces at the ends", () => {
    const name = emoji.repeat(MAX_GOAL_NAME_LENGTH);
    expect(normalizeGoal({ ...base, name: `  ${name}  ` }, today).name).toBe(
      name
    );
  });
});
