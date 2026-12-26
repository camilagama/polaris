// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalsPanel } from "./goals-panel";
import type { GoalsState } from "./use-goals";

/**
 * The Metas tab while the list is read again: what was on screen stays (the failure with its button, the cards), a
 * second read is not asked for, and a new goal is not filled from a list that is still being read.
 */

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
vi.mock("../subscription/limit-help", () => ({
  LimitHelp: (): ReactNode => null,
  LimitLeaveScope: ({ children }: { children: ReactNode }) => children,
  useLimitHelp: () => ({ help: null, show: vi.fn() }),
}));

const READ_FAILED = "Não foi possível ler as metas.";
const LOADING = "Carregando as metas…";
const RETRY = { name: "Tentar novamente" };
const REFRESH = { name: "Atualizar metas" };
const TARGET_FIELD = { name: /^Valor da meta/ };
const HELP = "Igual à sua última meta. Mude se quiser.";

const ENDED = {
  achievedValue: "4000.00",
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "00000000-0000-4000-8000-000000000001",
  kind: "net_sales",
  name: "Meta de novembro",
  organizationId: "org-1",
  paused: false,
  progress: null,
  settledAt: "2026-12-01T03:00:00.000Z",
  startsOn: "2026-11-01",
  status: "missed",
  target: "5000.00",
  updatedAt: "2026-12-01T03:00:00.000Z",
  version: 1,
} as unknown as GoalReadModel;

const reload = vi.fn(() => Promise.resolve(true));
let actionsHost: HTMLElement;

function panel(state: GoalsState) {
  return (
    <GoalsPanel
      actionsHost={actionsHost}
      goals={{ reload, state }}
      month="2026-12"
      organizationId="org-1"
      timezone="America/Sao_Paulo"
      today="2026-12-10"
    />
  );
}

beforeEach(() => {
  reload.mockClear();
  window.history.replaceState(null, "", "/dashboard?aba=metas");
  actionsHost = document.createElement("div");
  document.body.append(actionsHost);
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe("a failed read of the goals being tried again", () => {
  const retrying: GoalsState = {
    error: READ_FAILED,
    goals: [],
    isLoading: true,
  };

  it("keeps the sentence of the failure and its button on screen", () => {
    render(panel(retrying));

    expect(screen.getByText(READ_FAILED)).toBeTruthy();
    expect(screen.getByRole("button", RETRY)).toBeTruthy();
  });

  it("does not ask for another read on a second press", () => {
    render(panel(retrying));
    const retry = screen.getByRole("button", RETRY);

    fireEvent.click(retry);

    expect(retry.getAttribute("aria-disabled")).toBe("true");
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("the goals being read again over a list already on screen", () => {
  it("does not say it is loading the goals over the cards it has", () => {
    render(panel({ error: null, goals: [ENDED], isLoading: true }));

    expect(screen.getByRole("heading", { name: "Encerradas" })).toBeTruthy();
    expect(screen.queryByText(LOADING)).toBeNull();
  });

  it("says 'Atualizar metas' is busy while the read runs, and not after it", () => {
    const view = render(panel({ error: null, goals: [], isLoading: true }));
    expect(screen.getByRole("button", REFRESH).getAttribute("aria-busy")).toBe(
      "true"
    );

    view.rerender(panel({ error: null, goals: [], isLoading: false }));

    expect(
      screen.getByRole("button", REFRESH).getAttribute("aria-busy")
    ).toBeNull();
  });

  it("fills a new goal only when the read ends, never from the list still being read", () => {
    const view = render(
      panel({ error: null, goals: [ENDED], isLoading: true })
    );
    fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));

    const target = () =>
      screen.getByRole<HTMLInputElement>("textbox", TARGET_FIELD);
    expect(target().value).toBe("");
    expect(screen.queryByText(HELP)).toBeNull();

    view.rerender(panel({ error: null, goals: [ENDED], isLoading: false }));

    expect(target().value).toBe("5.000,00");
    expect(screen.getByText(HELP)).toBeTruthy();
  });
});
