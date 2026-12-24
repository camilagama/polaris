// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalBlock, OfflineGoalBlock } from "./home-goal";
import type { GoalProjection, GoalView } from "./home-model";
import { HomeRoleProvider } from "./home-parts";

vi.mock("@/ui/charts/on-demand", () => ({
  OnDemandRingChart: ({
    marker,
    progress,
  }: {
    marker?: number;
    progress: number;
  }) => (
    <span data-marker={marker} data-progress={progress} data-testid="ring" />
  ),
}));

const HIDDEN_VALUES_KEY = "polaris-valores";
const PAUSED_SENTENCE = "Pausada pelo plano: não é medida";
const ENDED_OFFLINE = "Esta meta terminou. O resultado sai com conexão.";

function goalOf(
  id: string,
  percent: string,
  overrides: Partial<GoalReadModel> = {}
): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-11-01T12:00:00.000Z",
    endsOn: "2026-11-30",
    id,
    kind: "net_sales",
    name: id,
    organizationId: "org",
    paused: false,
    progress: {
      percent,
      periodEnded: false,
      reached: false,
      value: "1500.00",
    },
    settledAt: null,
    startsOn: "2026-11-01",
    status: "active",
    target: "5000.00",
    updatedAt: "2026-11-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

const SETTLED = goalOf("meta-encerrada", "100.0", {
  achievedValue: "5200.00",
  progress: null,
  settledAt: "2026-11-15T12:00:00.000Z",
  status: "completed",
});

const noRetry = () => undefined;

function card({
  goals,
  projection = null,
  projections,
  view,
}: {
  goals: GoalReadModel[];
  projection?: GoalProjection | null;
  projections?: Record<string, GoalProjection | null>;
  view?: GoalView;
}) {
  const [first] = goals as [GoalReadModel, ...GoalReadModel[]];
  return render(
    <HomeRoleProvider value="owner">
      <GoalBlock
        block={{ data: goals, status: "ready" }}
        onRetry={noRetry}
        projection={projection}
        {...(projections ? { projections } : {})}
        today="2026-11-16"
        view={view ?? { goal: first, kind: "active", others: goals.length - 1 }}
      />
    </HomeRoleProvider>
  );
}

const reaches = (on: string, onLastDay: boolean): GoalProjection => ({
  kind: "reaches",
  on,
  onLastDay,
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(HIDDEN_VALUES_KEY);
});

describe("o anel da Meta", () => {
  it("enche na fração do atingido e põe o traço no ponto do período em que se está", () => {
    card({ goals: [goalOf("meta-a", "30.0")] });
    const ring = screen.getByTestId("ring");
    expect(ring.getAttribute("data-progress")).toBe("0.3");
    // 15 of the 30 days of November are over on the 16th
    expect(ring.getAttribute("data-marker")).toBe("0.5");
  });

  it("com os valores escondidos, o nome falado do anel não diz quanto é", () => {
    card({ goals: [goalOf("meta-a", "30.0")] });
    const ring = screen.getByRole("img");
    expect(ring.getAttribute("aria-label")).toContain("R$ 1.500,00");
    act(() => {
      window.localStorage.setItem(HIDDEN_VALUES_KEY, "escondidos");
      window.dispatchEvent(
        new StorageEvent("storage", { key: HIDDEN_VALUES_KEY })
      );
    });
    const spoken = ring.getAttribute("aria-label") ?? "";
    expect(spoken).toContain("30,0% da meta: valor escondido");
    expect(spoken).not.toContain("1.500");
    expect(spoken).not.toContain("5.000");
    act(() => {
      window.localStorage.removeItem(HIDDEN_VALUES_KEY);
      window.dispatchEvent(
        new StorageEvent("storage", { key: HIDDEN_VALUES_KEY })
      );
    });
  });

  it("a meta pausada pelo plano, que o servidor não mede, diz o motivo", () => {
    card({
      goals: [goalOf("meta-a", "30.0", { paused: true, progress: null })],
    });
    expect(screen.getByText(PAUSED_SENTENCE)).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("a meta que chega pausada e ainda com medida não desenha anel", () => {
    card({ goals: [goalOf("meta-a", "30.0", { paused: true })] });
    expect(screen.getByText(PAUSED_SENTENCE)).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("diz quantos dias faltam, ao lado do período", () => {
    card({ goals: [goalOf("meta-a", "30.0")] });
    expect(screen.getByText("1 a 30/11 · faltam 14 dias")).toBeTruthy();
  });
});

describe("a estimativa da Meta", () => {
  it("diz 'em' para um dia antes do fim e 'até' para o último dia, cada meta com a sua", () => {
    const goals = [goalOf("meta-a", "80.0"), goalOf("meta-b", "30.0")];
    card({
      goals,
      projection: reaches("25/11", false),
      projections: { "meta-b": reaches("30/11", true) },
    });
    const lines = [
      ...document.querySelectorAll('[data-goal-projection="batida"]'),
    ].map((line) => line.textContent);
    expect(lines).toEqual([
      "No ritmo atual, a meta deve ser batida em 25/11.",
      "No ritmo atual, a meta deve ser batida até 30/11.",
    ]);
  });

  it("o (i) explica a estimativa quando só a segunda meta tem uma", () => {
    card({
      goals: [goalOf("meta-a", "80.0"), goalOf("meta-b", "30.0")],
      projections: { "meta-b": { kind: "no_sales" } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sobre Meta" }));
    expect(screen.getByRole("dialog").textContent).toContain(
      "Estimativa: a média dos últimos"
    );
  });
});

describe("a Meta sem conexão", () => {
  it("a meta em andamento cujo período acabou não mostra percentual", () => {
    render(
      <OfflineGoalBlock
        goal={{ ended: true, goal: goalOf("meta-a", "30.0"), kind: "active" }}
      />
    );
    expect(screen.getByText(ENDED_OFFLINE)).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("a meta encerrada no mês não oferece Definir meta, e com conexão oferece", () => {
    render(<OfflineGoalBlock goal={{ goal: SETTLED, kind: "settled" }} />);
    expect(screen.getByText("Meta atingida")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Definir meta" })).toBeNull();
    cleanup();
    card({ goals: [SETTLED], view: { goal: SETTLED, kind: "settled" } });
    expect(screen.getByRole("link", { name: "Definir meta" })).toBeTruthy();
  });
});
