// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalsPanel } from "./goals-panel";

vi.mock("./use-goal-commands", () => ({
  useGoalCommands: () => ({
    busy: null,
    cancel: vi.fn(),
    clearFeedback: vi.fn(),
    create: vi.fn(),
    feedback: null,
    update: vi.fn(),
  }),
}));
vi.mock("./goal-card", () => ({
  ActiveGoalCard: () => null,
  SettledGoalCard: (props: { goal: GoalReadModel }) => (
    <span data-testid="settled-card">{props.goal.id}</span>
  ),
}));
vi.mock("../subscription/limit-help", () => ({
  LimitHelp: () => null,
  LimitLeaveScope: ({ children }: { children: unknown }) => children,
  useLimitHelp: () => ({ help: null, show: vi.fn() }),
}));

function goal(overrides: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id: "outubro",
    kind: "net_sales",
    name: null,
    organizationId: "org_1",
    paused: false,
    progress: null,
    settledAt: "2026-11-03T12:00:00.000Z",
    startsOn: "2026-10-01",
    status: "missed",
    target: "5000.00",
    updatedAt: "2026-11-03T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

afterEach(cleanup);

describe("o painel ordena as encerradas no fuso da loja", () => {
  it("a cancelada em 01/11 no dia da loja fica acima da que acabou em 31/10", () => {
    // um fuso que não é o do aparelho: 23h UTC do último dia de outubro já é novembro lá
    render(
      <GoalsPanel
        actionsHost={null}
        goals={{
          reload: async () => true,
          state: {
            error: null,
            goals: [
              goal({}),
              goal({
                id: "cancelada",
                settledAt: null,
                status: "cancelled",
                updatedAt: "2026-10-31T23:00:00.000Z",
              }),
            ],
            isLoading: false,
          },
        }}
        month="2026-11"
        organizationId="org_1"
        timezone="Pacific/Auckland"
        today="2026-11-05"
      />
    );

    expect(
      screen.getAllByTestId("settled-card").map((card) => card.textContent)
    ).toEqual(["cancelada", "outubro"]);
  });
});
