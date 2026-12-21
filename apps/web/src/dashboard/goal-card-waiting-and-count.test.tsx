import type { GoalReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const base: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: null,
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

const onDone = () => Promise.resolve("ok" as const);

function card(goal: GoalReadModel, today: string) {
  return renderToStaticMarkup(
    <ActiveGoalCard
      busyKey={null}
      goal={goal}
      onCancel={onDone}
      onSave={onDone}
      organizationId="org"
      timezone="America/Sao_Paulo"
      today={today}
    />
  );
}

const VALUETEXT = /aria-valuetext="([^"]*)"/;

describe("a linha do ritmo de uma meta que já começou", () => {
  it.each([
    ["no primeiro dia", base, "2026-11-01"],
    [
      "com o período acabado",
      {
        ...base,
        progress: {
          ...base.progress,
          periodEnded: true,
        } as GoalReadModel["progress"],
      },
      "2026-12-01",
    ],
    [
      "com a meta batida",
      {
        ...base,
        progress: {
          ...base.progress,
          reached: true,
        } as GoalReadModel["progress"],
      },
      "2026-11-19",
    ],
  ])("não diz que a meta ainda não começou %s", (_name, goal, today) => {
    expect(card(goal, today)).not.toContain("Ainda não começou");
  });
});

describe("o valor da meta de contagem na barra", () => {
  const counted = (target: string): GoalReadModel => ({
    ...base,
    kind: "sale_count",
    progress: {
      percent: "0.0",
      periodEnded: false,
      reached: false,
      value: "0",
    },
    target,
  });

  it("escreve 1 venda no singular", () => {
    expect(VALUETEXT.exec(card(counted("1"), "2026-11-19"))?.[1]).toContain(
      "de 1 venda,"
    );
  });

  it("escreve vendas no plural a partir de 2", () => {
    expect(VALUETEXT.exec(card(counted("5"), "2026-11-19"))?.[1]).toContain(
      "de 5 vendas,"
    );
  });
});
