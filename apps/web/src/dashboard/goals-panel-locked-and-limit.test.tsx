// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOAL_LIMIT_CANCEL_HINT, GOAL_LIMIT_REACHED } from "./goal-errors";
import { GoalsPanel } from "./goals-panel";

/**
 * What the Metas tab hands to the cards while a command runs and to the form when the plan refuses a new goal. The
 * cards and the form are the real ones; the commands' state and the plan's help are replaced.
 */

const h = vi.hoisted(() => ({
  busy: null as string | null,
  feedback: null as { kind: "error" | "success"; text: string } | null,
}));

vi.mock("./use-goal-commands", () => ({
  useGoalCommands: () => ({
    busy: h.busy,
    cancel: vi.fn(),
    clearFeedback: vi.fn(),
    create: vi.fn(),
    feedback: h.feedback,
    update: vi.fn(),
  }),
}));
vi.mock("../subscription/limit-help", () => ({
  LimitHelp: (): ReactNode => null,
  LimitLeaveScope: ({ children }: { children: ReactNode }) => children,
  useLimitHelp: () => ({ help: null, show: vi.fn() }),
}));

function goal(id: string, name: string) {
  return {
    achievedValue: null,
    createdAt: "2026-11-01T12:00:00.000Z",
    endsOn: "2026-12-31",
    id,
    kind: "net_sales",
    name,
    organizationId: "org-1",
    paused: false,
    progress: {
      percent: "30.0",
      periodEnded: false,
      reached: false,
      value: "1500.00",
    },
    settledAt: null,
    startsOn: "2026-12-01",
    status: "active",
    target: "5000.00",
    updatedAt: "2026-12-01T12:00:00.000Z",
    version: 1,
  } as unknown as GoalReadModel;
}

function mount(goals: GoalReadModel[]) {
  render(
    <GoalsPanel
      actionsHost={null}
      goals={{
        reload: () => Promise.resolve(true),
        state: { error: null, goals, isLoading: false },
      }}
      month="2026-12"
      organizationId="org-1"
      timezone="America/Sao_Paulo"
      today="2026-12-10"
    />
  );
}

beforeEach(() => {
  h.busy = null;
  h.feedback = null;
  window.history.replaceState(null, "", "/dashboard?aba=metas");
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("the cards while a command runs", () => {
  it("lock 'Editar' and the menu of every goal, so no second command starts", () => {
    h.busy = "update:a";
    mount([goal("a", "Primeira"), goal("b", "Segunda")]);

    for (const name of ["Primeira", "Segunda"]) {
      const edit = screen.getByRole<HTMLButtonElement>("button", {
        name: `Editar meta ${name}`,
      });
      const menu = screen.getByRole<HTMLButtonElement>("button", {
        name: `Mais ações para ${name}`,
      });
      expect(edit.disabled).toBe(true);
      expect(menu.disabled).toBe(true);
    }
  });
});

describe("the plan's limit refusing a new goal", () => {
  it("says inside the form that cancelling a goal opens a place", async () => {
    h.feedback = { kind: "error", text: GOAL_LIMIT_REACHED };
    window.history.replaceState(null, "", "/dashboard?aba=metas&meta=nova");
    mount([goal("a", "Primeira")]);

    const dialog = await screen.findByRole("dialog");

    expect(within(dialog).getByText(GOAL_LIMIT_CANCEL_HINT)).toBeTruthy();
  });
});
