// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardPage } from "./dashboard-page";

/**
 * The count beside "Metas" in the tabs of the Resultado: the goals in progress, only when there is at least one and only
 * once the list is read. A list still loading, or one that failed, says nothing (never "0 em andamento", never an old count).
 */

interface GoalsState {
  error: string | null;
  goals: Array<{
    endsOn: string;
    id: string;
    startsOn: string;
    status: "active";
  }>;
  isLoading: boolean;
}

const h = vi.hoisted(() => ({ goals: null as unknown as GoalsState }));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useRuntimeSnapshot: () => ({ status: "unavailable" }),
}));
vi.mock("./goals-panel", () => ({ GoalsPanel: () => null }));
vi.mock("./use-goals", () => ({
  useGoals: () => ({ reload: () => undefined, state: h.goals }),
}));
vi.mock("./use-period-summary", () => ({
  useComparisonReads: () => ({ comparison: null, salesComparison: null }),
  usePeriodSummary: () => ({
    refresh: () => undefined,
    state: {
      error: null,
      isLoading: true,
      serverFailed: false,
      source: "server",
      summary: null,
    },
  }),
}));

const goal = (id: string) => ({
  endsOn: "2026-10-31",
  id,
  startsOn: "2026-10-01",
  status: "active" as const,
});

function show(state: Partial<GoalsState>) {
  h.goals = { error: null, goals: [], isLoading: false, ...state };
  return render(<DashboardPage />);
}

const IN_PROGRESS = "em andamento";

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-25T15:00:00.000Z"),
    toFake: ["Date"],
  });
  window.history.replaceState(null, "", "/?screen=dashboard");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the count of goals in progress beside the Metas tab", () => {
  it("says how many goals are in progress once the list is read", () => {
    show({ goals: [goal("a"), goal("b")] });
    expect(screen.getByText(IN_PROGRESS).parentElement?.textContent).toBe(
      "2 em andamento"
    );
  });

  it("is not there with no goal in progress", () => {
    show({});
    expect(screen.queryByText(IN_PROGRESS)).toBeNull();
  });

  it("is not there while the list is read, even over the goals of the read before", () => {
    show({ goals: [goal("a")], isLoading: true });
    expect(screen.queryByText(IN_PROGRESS)).toBeNull();
  });

  it("is not there when the list could not be read, even over the goals of the read before", () => {
    show({ error: "Não deu para carregar as metas.", goals: [goal("a")] });
    expect(screen.queryByText(IN_PROGRESS)).toBeNull();
  });
});
