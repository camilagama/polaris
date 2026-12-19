import type { GoalReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ActiveGoalCard } from "./goal-card";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

function progress(
  percent: string,
  over: Partial<NonNullable<GoalReadModel["progress"]>> = {}
): NonNullable<GoalReadModel["progress"]> {
  return {
    percent,
    periodEnded: false,
    reached: false,
    value: "1500.00",
    ...over,
  };
}

const base: GoalReadModel = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-11-30",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: null,
  organizationId: "org",
  paused: false,
  progress: progress("30.0"),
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

const MARKER = /data-slot="progress-marker"[^>]*style="left:([\d.]+)%"/;
const MARKER_HIDDEN =
  /<span[^>]*aria-hidden="true"[^>]*data-slot="progress-marker"/;
const VALUETEXT = /aria-valuetext="([^"]*)"/;
const SLOT = /data-pace="([^"]*)"/;
const AMOUNT_AFTER_EXPECTED =
  /deveria estar em <span class="([^"]*)"[^>]*>R\$ 3\.000,00<\/span>/;
const PACE_WORD = /Adiantada|No ritmo|Atrasada/;

describe("o ritmo na barra da aba Metas", () => {
  it("põe o traço em dias passados ÷ dias do período e diz o estado em palavras", () => {
    const html = card(base, "2026-11-19");
    expect(Number(MARKER.exec(html)?.[1])).toBeCloseTo(60, 5);
    expect(html).toMatch(MARKER_HIDDEN);
    expect(VALUETEXT.exec(html)?.[1]).toBe(
      "R$ 1.500,00 de R$ 5.000,00, 30,0%. Atrasada: o esperado até hoje era 60%."
    );
    expect(SLOT.exec(html)?.[1]).toBe("behind");
    expect(html).toContain("Atrasada");
    expect(html).toContain("deveria estar em ");
    expect(html).toContain("R$ 3.000,00");
  });

  it("escreve o valor do ritmo na fonte da frase, com algarismos tabulares", () => {
    const html = card(base, "2026-11-19");
    const amount = AMOUNT_AFTER_EXPECTED.exec(html);
    expect(amount?.[1]).toBeDefined();
    expect(amount?.[1]).not.toContain("font-mono");
    expect(amount?.[1]).toContain("tabular-nums");
  });

  it("não muda a frase do ritmo de uma meta de contagem", () => {
    const html = card(
      {
        ...base,
        kind: "sale_count",
        progress: progress("30", { value: "15" }),
        target: "50",
      },
      "2026-11-19"
    );
    expect(html).toContain("deveria estar em 30 vendas\u00a0hoje");
    expect(html).not.toContain("font-mono");
  });

  it("escreve Adiantada e No ritmo", () => {
    const ahead = { ...base, progress: progress("80.0") };
    const near = { ...base, progress: progress("58.0") };
    expect(SLOT.exec(card(ahead, "2026-11-19"))?.[1]).toBe("ahead");
    expect(SLOT.exec(card(near, "2026-11-19"))?.[1]).toBe("on_pace");
  });

  it.each([
    ["primeiro dia", base, "2026-11-01"],
    ["antes do início", base, "2026-10-31"],
    [
      "período acabado",
      { ...base, progress: progress("30.0", { periodEnded: true }) },
      "2026-12-01",
    ],
  ])(
    "sem traço nem palavra no %s, e a linha continua reservada",
    (_name, goal, today) => {
      const html = card(goal, today);
      expect(html).not.toContain("progress-marker");
      expect(html).not.toMatch(PACE_WORD);
      expect(VALUETEXT.exec(html)?.[1]).toBe(
        "R$ 1.500,00 de R$ 5.000,00, 30,0%"
      );
      expect(SLOT.exec(html)?.[1]).toBe("");
    }
  );

  it("meta pausada e sem progresso lido não têm barra, traço nem linha", () => {
    for (const goal of [
      { ...base, paused: true },
      { ...base, progress: null },
    ]) {
      const html = card(goal, "2026-11-19");
      expect(html).not.toContain("progress-marker");
      expect(html).not.toContain("data-pace");
    }
  });
});

const DOT_THEN_PLAIN_SPACE = /· (?!<)/;

describe("o separador da linha do período da meta", () => {
  const NBSP = String.fromCodePoint(0xa0);

  it("prende cada ponto ao texto seguinte com espaço inseparável", () => {
    const html = card(
      {
        ...base,
        endsOn: "2026-12-31",
        name: "Meta de fim de ano",
        startsOn: "2026-12-24",
      },
      "2026-11-30"
    );
    expect(html).toContain(`·${NBSP}`);
    expect(html).toContain(`·${NBSP}24 a 31/12`);
    expect(html).toContain(`Ainda não começou ·${NBSP}começa em 24/12`);
    expect(html).not.toMatch(DOT_THEN_PLAIN_SPACE);
  });
});
