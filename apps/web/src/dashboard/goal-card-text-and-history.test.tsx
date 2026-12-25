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
import { saveHiddenValues } from "../lib/hidden-values";
import { ActiveGoalCard, SettledGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: { targetChanges: () => new Promise(() => undefined) },
  },
}));

const GOAL = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: "Novembro",
  organizationId: "org",
  paused: false,
  progress: {
    percent: "30.0",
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
} as GoalReadModel;

const HISTORY_GROUP = { name: "Mudanças da meta Novembro" };
const done = () => Promise.resolve("ok" as const);

function renderActive(overrides: Partial<GoalReadModel>, today: string) {
  return render(
    <ActiveGoalCard
      busyKey={null}
      goal={{ ...GOAL, ...overrides }}
      onCancel={done}
      onSave={done}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today={today}
    />
  );
}

function renderSettled(overrides: Partial<GoalReadModel>) {
  return render(
    <SettledGoalCard
      goal={{
        ...GOAL,
        progress: null,
        settledAt: "2026-12-01T12:00:00.000Z",
        status: "completed",
        ...overrides,
      }}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today="2026-12-10"
    />
  );
}

const cardText = () => document.body.textContent?.replaceAll("\u00a0", " ");

/** The choice made in another tab: the page reads the storage again when the event says it changed. */
function chooseInAnotherTab(hidden: boolean) {
  saveHiddenValues(window.localStorage, hidden);
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
  });
}

afterEach(() => {
  // before the unmount: only a mounted screen hears the event
  chooseInAnotherTab(false);
  cleanup();
});

describe("o texto do cartão da meta em andamento", () => {
  it("não escreve o ano no período da meta do ano corrente", () => {
    renderActive({}, "2026-11-19");
    expect(cardText()).toContain("30/11");
    expect(cardText()).not.toContain("2026");
  });

  it("diz 'deveria estar em 1 venda hoje' no singular", () => {
    renderActive(
      {
        kind: "sale_count",
        progress: {
          percent: "0.0",
          periodEnded: false,
          reached: false,
          value: "0",
        },
        target: "30",
      },
      "2026-11-02"
    );
    expect(cardText()).toContain("deveria estar em 1 venda hoje");
  });

  it("com os valores escondidos, o leitor de tela também não ouve os valores", () => {
    renderActive({}, "2026-11-19");
    chooseInAnotherTab(true);
    const spoken = screen
      .getByRole("progressbar")
      .getAttribute("aria-valuetext");
    expect(spoken).toContain("valor escondido de valor escondido");
    expect(spoken).not.toContain("1.500");
    expect(spoken).not.toContain("5.000");
  });
});

describe("a frase da meta encerrada sem o valor atingido", () => {
  it("batida: diz só 'Meta batida.'", () => {
    renderSettled({ status: "completed" });
    expect(screen.getByText("Meta batida.")).toBeTruthy();
  });

  it("não atingida: diz 'Meta não atingida.' e quando acabou", () => {
    renderSettled({ status: "missed" });
    expect(cardText()).toContain("Meta não atingida. Acabou em 01/12/2026.");
    expect(cardText()).not.toContain("Faltou");
  });
});

describe("as mudanças da meta encerrada", () => {
  it("o botão mostra as mudanças e o segundo toque as esconde", () => {
    renderSettled({});
    expect(screen.queryByRole("group", HISTORY_GROUP)).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Mudanças da meta Novembro" })
    );
    expect(screen.getByRole("group", HISTORY_GROUP)).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Ocultar mudanças da meta Novembro" })
    );
    expect(screen.queryByRole("group", HISTORY_GROUP)).toBeNull();
  });
});
