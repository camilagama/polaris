import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { lastGoalFill, parseGoalTarget } from "./goal-model";

function goal(changes: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-11-01T12:00:00.000Z",
    endsOn: "2026-11-30",
    id: "00000000-0000-4000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org_1",
    paused: false,
    progress: null,
    settledAt: "2026-12-01T03:00:00.000Z",
    startsOn: "2026-11-01",
    status: "missed",
    target: "5000.00",
    updatedAt: "2026-12-01T03:00:00.000Z",
    version: 1,
    ...changes,
  };
}

describe("lastGoalFill: o que Nova meta traz da última meta encerrada", () => {
  it.each(["completed", "missed"] as const)(
    "uma meta %s serve de base, com o tipo e o valor dela",
    (status) => {
      expect(
        lastGoalFill([goal({ kind: "operating_result", status })])
      ).toEqual({
        fromLastGoal: true,
        kind: "operating_result",
        target: "5.000,00",
      });
    }
  );

  it.each([
    ["5000.00", "5.000,00"],
    ["999.90", "999,90"],
    ["1234567.05", "1.234.567,05"],
    ["80", "80,00"],
  ])("o dinheiro %s entra no campo como %s", (target, text) => {
    const fill = lastGoalFill([goal({ target })]);

    expect(fill?.target).toBe(text);
    expect(parseGoalTarget("net_sales", text)).toMatchObject({ ok: true });
  });

  it("o número de vendas entra sem casas nem ponto", () => {
    expect(
      lastGoalFill([goal({ kind: "sale_count", target: "1500" })])?.target
    ).toBe("1500");
  });

  it("vale a de fim mais recente, não a encerrada por último", () => {
    const fill = lastGoalFill([
      goal({
        endsOn: "2026-10-31",
        id: "a",
        settledAt: "2026-12-20T03:00:00.000Z",
        target: "100.00",
      }),
      goal({ endsOn: "2026-11-30", id: "b", target: "200.00" }),
    ]);

    expect(fill?.target).toBe("200,00");
  });

  it("no empate da data de fim vale a criada por último, em qualquer ordem", () => {
    const older = goal({
      createdAt: "2026-11-01T12:00:00.000Z",
      id: "a",
      target: "100.00",
    });
    const newer = goal({
      createdAt: "2026-11-02T12:00:00.000Z",
      id: "b",
      target: "200.00",
    });

    expect(lastGoalFill([older, newer])?.target).toBe("200,00");
    expect(lastGoalFill([newer, older])?.target).toBe("200,00");
  });

  it("a meta cancelada nunca serve de base, mesmo sendo a de fim mais recente", () => {
    const cancelled = goal({
      endsOn: "2026-12-15",
      id: "c",
      status: "cancelled",
      target: "900.00",
    });

    expect(lastGoalFill([cancelled])).toBeNull();
    expect(lastGoalFill([cancelled, goal({ target: "100.00" })])?.target).toBe(
      "100,00"
    );
  });

  it.each([false, true])(
    "com meta em andamento (pausada: %s) não traz nada",
    (paused) => {
      expect(
        lastGoalFill([
          goal({ id: "a" }),
          goal({ id: "b", paused, settledAt: null, status: "active" }),
        ])
      ).toBeNull();
    }
  );

  it("sem meta nenhuma não traz nada", () => {
    expect(lastGoalFill([])).toBeNull();
  });
});
