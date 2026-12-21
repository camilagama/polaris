import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { groupGoals, validateGoalEdit } from "./goal-model";

function goal(overrides: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id: "00000000-0000-4000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org-1",
    paused: false,
    progress: null,
    settledAt: null,
    startsOn: "2026-10-01",
    status: "active",
    target: "1000.00",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

describe("groupGoals: o desempate das metas em andamento", () => {
  it("com o mesmo fim, a que começou antes vem primeiro, e só com o mesmo início decide o id", () => {
    const startedLate = goal({
      endsOn: "2026-10-31",
      id: "a",
      startsOn: "2026-10-10",
    });
    const sameStartSecond = goal({
      endsOn: "2026-10-31",
      id: "c",
      startsOn: "2026-10-01",
    });
    const sameStartFirst = goal({
      endsOn: "2026-10-31",
      id: "b",
      startsOn: "2026-10-01",
    });
    const endsSooner = goal({
      endsOn: "2026-10-15",
      id: "z",
      startsOn: "2026-10-12",
    });
    const { active } = groupGoals([
      startedLate,
      sameStartSecond,
      endsSooner,
      sameStartFirst,
    ]);
    expect(active.map(({ id }) => id)).toEqual(["z", "b", "c", "a"]);
  });
});

describe("validateGoalEdit: nome grande demais com o valor certo", () => {
  it.each([
    ["net_sales", "2.000"],
    ["sale_count", "5"],
  ] as const)(
    "na meta de %s não devolve o que enviar, só o erro do nome",
    (kind, target) => {
      const result = validateGoalEdit(kind, { name: "x".repeat(101), target });
      expect(result.input).toBeNull();
      expect(result.errors.name).toBe("Use no máximo 100 caracteres.");
      expect(result.errors.target).toBeUndefined();
    }
  );

  it("com o nome de 100 caracteres e o valor certo, devolve o que enviar", () => {
    const name = "y".repeat(100);
    expect(validateGoalEdit("sale_count", { name, target: "5" })).toEqual({
      errors: {},
      input: { name, target: "5" },
    });
  });
});
