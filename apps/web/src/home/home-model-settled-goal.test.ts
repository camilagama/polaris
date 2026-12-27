import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { pickGoal } from "./home-model";

const SAO_PAULO = "America/Sao_Paulo";

function goal(overrides: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: "400.00",
    createdAt: "2026-09-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id: "0199c2d0-0000-7000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org",
    paused: false,
    progress: null,
    settledAt: "2026-11-02T12:00:00.000Z",
    startsOn: "2026-09-01",
    status: "missed",
    target: "1000.00",
    updatedAt: "2026-11-02T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

const shown = (goals: GoalReadModel[], today: string) => {
  const view = pickGoal(goals, today, SAO_PAULO);
  return view.kind === "settled" ? view.goal.id : view.kind;
};

describe("pickGoal sem meta ativa: a que acabou por último", () => {
  it("entre as dos últimos 7 dias, mostra a do período que acabou por último, não a fechada por último", () => {
    const september = goal({
      endsOn: "2026-09-30",
      id: "setembro",
      settledAt: "2026-11-02T13:00:00.000Z",
    });
    const october = goal({ endsOn: "2026-10-31", id: "outubro" });

    expect(shown([september, october], "2026-11-03")).toBe("outubro");
    expect(shown([october, september], "2026-11-03")).toBe("outubro");
  });

  it("o limite de 7 dias continua contado do fechamento", () => {
    const septemberReadNow = goal({ endsOn: "2026-09-30", id: "setembro" });
    const octoberReadBefore = goal({
      endsOn: "2026-10-12",
      id: "outubro",
      settledAt: "2026-10-13T12:00:00.000Z",
      status: "completed",
    });

    expect(shown([octoberReadBefore, septemberReadNow], "2026-11-03")).toBe(
      "setembro"
    );
  });
});
