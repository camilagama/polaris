import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { orderGoalsByProximity } from "./home-model";

function goal(overrides: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id: "0199c2d0-0000-7000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org",
    paused: false,
    progress: {
      percent: "50.0",
      periodEnded: false,
      reached: false,
      value: "1.00",
    },
    settledAt: null,
    startsOn: "2026-10-01",
    status: "active",
    target: "1000.00",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

describe("orderGoalsByProximity: o empate que sobra", () => {
  it("com o mesmo percentual e o mesmo fim, abre a que começou antes, mesmo que o id dela venha depois", () => {
    const ordered = orderGoalsByProximity([
      goal({
        id: "0199c2d0-0000-7000-8000-000000000101",
        startsOn: "2026-10-20",
      }),
      goal({
        id: "0199c2d0-0000-7000-8000-000000000102",
        startsOn: "2026-10-05",
      }),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual([
      "0199c2d0-0000-7000-8000-000000000102",
      "0199c2d0-0000-7000-8000-000000000101",
    ]);
  });

  it("só então desempata pelo id", () => {
    const ordered = orderGoalsByProximity([
      goal({ id: "0199c2d0-0000-7000-8000-000000000202" }),
      goal({ id: "0199c2d0-0000-7000-8000-000000000201" }),
    ]);
    expect(ordered.map((entry) => entry.id)).toEqual([
      "0199c2d0-0000-7000-8000-000000000201",
      "0199c2d0-0000-7000-8000-000000000202",
    ]);
  });
});
