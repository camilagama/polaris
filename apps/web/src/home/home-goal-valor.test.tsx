import type { GoalReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GoalBlock } from "./home-goal";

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

const noRetry = () => undefined;

const view = (goal: GoalReadModel) =>
  renderToStaticMarkup(
    <GoalBlock
      block={{ data: [goal], status: "ready" }}
      onRetry={noRetry}
      projection={null}
      today="2026-11-10"
      view={{ goal, kind: "active", others: 0 }}
    />
  );

const CURRENT_LINE = /<p class="[^"]*text-value-md[^"]*">(.*?)<\/p>/;
const TARGET_LINE =
  /<p class="[^"]*text-muted-foreground text-support">(de .*?)<\/p>/;
const MONO = /\bfont-mono\b/;

describe("o valor da Meta no Início", () => {
  it("o valor de destaque leva o corte do KPI: R$ e centavos menores", () => {
    const line = CURRENT_LINE.exec(view(base))?.[1] ?? "";
    expect(line).toContain('data-money-currency=""');
    expect(line).toContain('data-money-cents=""');
    expect(line).toContain("1.500");
  });

  it("o alvo é uma linha de frase em Geist: 'de R$ 5.000,00', sem mono", () => {
    const line = TARGET_LINE.exec(view(base))?.[1] ?? "";
    expect(line).toContain("de ");
    expect(line).toContain("R$ 5.000,00");
    expect(line).not.toMatch(MONO);
    expect(line).toContain("tabular-nums");
  });

  it("meta de contagem: o destaque é um Figure e o alvo, texto da frase", () => {
    const count: GoalReadModel = {
      ...base,
      kind: "sale_count",
      progress: {
        percent: "76.0",
        periodEnded: false,
        reached: false,
        value: "38",
      },
      target: "50",
    };
    const html = view(count);
    expect(CURRENT_LINE.exec(html)?.[1]).toContain('data-figure=""');
    expect(TARGET_LINE.exec(html)?.[1]).toBe("de 50");
  });
});
