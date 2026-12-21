// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOAL_LIMIT_CANCEL_HINT, GOAL_LIMIT_REACHED } from "./goal-errors";
import { GoalsPanel } from "./goals-panel";
import type { GoalsState } from "./use-goals";

/**
 * The hint under the plan's limit ("Cancele uma meta para abrir lugar.", shown only with the limit's notice and only
 * while a goal takes a place) and the way to the Pro under a goal that the plan paused. The panel, its cards and the
 * plan's help are the real ones; only the commands' notice, the network and the organization are replaced.
 */

const h = vi.hoisted(() => ({
  feedback: null as { kind: "error" | "success"; text: string } | null,
  readPlan: vi.fn(),
}));

vi.mock("./use-goal-commands", () => ({
  useGoalCommands: () => ({
    busy: null,
    cancel: vi.fn(),
    clearFeedback: vi.fn(),
    create: vi.fn(),
    feedback: h.feedback,
    update: vi.fn(),
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { billing: { readPlan: (input: unknown) => h.readPlan(input) } },
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-1",
  }),
}));

const FREE_PLAN = {
  limits: { goals: 1, images: 50, variants: 50 },
  state: "free",
  usage: { goals: 1, images: 0, variants: 0 },
};

const PRO_LINK = { name: "Conhecer o Pro" };
const PAUSED_TEXT = /esta meta está pausada/;

function makeGoal(id: string, over: Partial<GoalReadModel> = {}) {
  return {
    achievedValue: null,
    createdAt: "2026-11-01T12:00:00.000Z",
    endsOn: "2026-12-31",
    id,
    kind: "net_sales",
    name: `Meta ${id}`,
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
    ...over,
  } as unknown as GoalReadModel;
}

const active = (id: string) => makeGoal(id);
const pausedByPlan = (id: string) => makeGoal(id, { paused: true });
const settled = (id: string, status: "cancelled" | "missed") =>
  makeGoal(id, {
    progress: null,
    settledAt: "2026-12-05T12:00:00.000Z",
    status,
  } as Partial<GoalReadModel>);
const cancelled = (id: string) => settled(id, "cancelled");
const missed = (id: string) => settled(id, "missed");

function mount(goals: GoalReadModel[]) {
  const state: GoalsState = { error: null, goals, isLoading: false };
  return render(
    <GoalsPanel
      actionsHost={null}
      goals={{ reload: () => Promise.resolve(true), state }}
      month="2026-12"
      organizationId="org-1"
      timezone="America/Sao_Paulo"
      today="2026-12-10"
    />
  );
}

beforeEach(() => {
  h.feedback = null;
  h.readPlan.mockReset();
  h.readPlan.mockResolvedValue(FREE_PLAN);
  window.history.replaceState({}, "", "/dashboard?aba=metas");
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("Metas pausadas pelo plano: o caminho para o Pro", () => {
  it("com uma meta pausada entre outras, mostra a ajuda das metas pausadas", async () => {
    mount([active("a"), pausedByPlan("b"), active("c")]);
    expect(screen.getAllByText(PAUSED_TEXT)).toHaveLength(1);
    const paused = screen.getByText(PAUSED_TEXT).closest("p");
    if (!paused) {
      throw new Error("a meta pausada não tem parágrafo");
    }
    expect(await within(paused).findByRole("link", PRO_LINK)).toBeTruthy();
    expect(screen.getAllByRole("link", PRO_LINK)).toHaveLength(1);
    expect(h.readPlan).toHaveBeenCalledTimes(1);
  });

  it("sem meta pausada, não oferece o Pro nem lê o plano", () => {
    mount([active("a"), cancelled("b")]);
    expect(screen.queryByText(PAUSED_TEXT)).toBeNull();
    expect(screen.queryByRole("link", PRO_LINK)).toBeNull();
    expect(h.readPlan).not.toHaveBeenCalled();
  });
});

describe("Limite de metas atingido: a dica de abrir lugar", () => {
  beforeEach(() => {
    h.feedback = { kind: "error", text: GOAL_LIMIT_REACHED };
  });

  it("com uma meta em andamento e outra encerrada, diz que cancelar abre lugar", () => {
    mount([cancelled("a"), active("b")]);
    expect(screen.getByText(GOAL_LIMIT_REACHED)).toBeTruthy();
    expect(screen.getByText(GOAL_LIMIT_CANCEL_HINT)).toBeTruthy();
  });

  it("só com uma meta em andamento, diz que cancelar abre lugar", () => {
    mount([active("a")]);
    expect(screen.getByText(GOAL_LIMIT_CANCEL_HINT)).toBeTruthy();
  });

  it("uma meta pausada pelo plano ainda ocupa lugar: diz que cancelar abre lugar", () => {
    mount([pausedByPlan("a"), cancelled("b")]);
    expect(screen.getByText(GOAL_LIMIT_CANCEL_HINT)).toBeTruthy();
  });

  it("sem meta em andamento, não diz que cancelar abre lugar", () => {
    mount([cancelled("a"), missed("b")]);
    expect(screen.getByText(GOAL_LIMIT_REACHED)).toBeTruthy();
    expect(screen.queryByText(GOAL_LIMIT_CANCEL_HINT)).toBeNull();
  });

  it("outro aviso de erro não traz a dica de abrir lugar", () => {
    h.feedback = { kind: "error", text: "Não foi possível salvar a meta." };
    mount([active("a")]);
    expect(screen.getByText("Não foi possível salvar a meta.")).toBeTruthy();
    expect(screen.queryByText(GOAL_LIMIT_CANCEL_HINT)).toBeNull();
  });
});
