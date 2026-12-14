// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveGoalCard, SettledGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const goal: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-10-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000101",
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
};

const SETTLED: Partial<GoalReadModel> = {
  achievedValue: "5200.00",
  progress: null,
  settledAt: "2026-12-01T03:05:00.000Z",
};

const done = () => Promise.resolve("ok" as const);

afterEach(cleanup);

/** What the card shows beside its title as the badge: the text, the tone and whether it carries the check. */
function badgeOf(
  card: "active" | "settled",
  overrides: Partial<GoalReadModel>
) {
  const next = { ...goal, ...overrides };
  const { container } = render(
    card === "active" ? (
      <ActiveGoalCard
        busyKey={null}
        goal={next}
        onCancel={done}
        onSave={done}
        organizationId="org"
        timezone="America/Sao_Paulo"
        today="2026-11-19"
      />
    ) : (
      <SettledGoalCard
        goal={next}
        organizationId="org"
        timezone="America/Sao_Paulo"
        today="2026-12-10"
      />
    )
  );
  const badges = [...container.querySelectorAll('[data-slot="badge"]')];
  return badges.map((badge) => ({
    check: badge.querySelector("svg") !== null,
    text: badge.textContent,
    variant: badge.getAttribute("data-variant"),
  }));
}

describe("o selo do cartão de meta", () => {
  it("meta em andamento não leva selo: o grupo da lista já diz Em andamento", () => {
    expect(badgeOf("active", {})).toEqual([]);
  });

  it("meta pausada pelo plano leva o selo âmbar Pausada pelo plano, sem o visto", () => {
    expect(badgeOf("active", { paused: true })).toEqual([
      { check: false, text: "Pausada pelo plano", variant: "warning" },
    ]);
  });

  it("meta concluída leva o selo Concluída com o visto", () => {
    expect(badgeOf("settled", { ...SETTLED, status: "completed" })).toEqual([
      { check: true, text: "Concluída", variant: "secondary" },
    ]);
  });

  it("meta não atingida leva o selo Não atingida, de contorno e sem o visto", () => {
    expect(
      badgeOf("settled", {
        ...SETTLED,
        achievedValue: "3100.00",
        status: "missed",
      })
    ).toEqual([{ check: false, text: "Não atingida", variant: "outline" }]);
  });

  it("meta cancelada leva o selo Cancelada, de contorno e sem o visto", () => {
    expect(
      badgeOf("settled", {
        ...SETTLED,
        achievedValue: null,
        status: "cancelled",
      })
    ).toEqual([{ check: false, text: "Cancelada", variant: "outline" }]);
  });
});
