// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { KpiCards, type MonthPart } from "./home-kpi-cards";
import type { HomeFigures } from "./use-home";

const TODAY = "2026-10-23";

interface Line {
  costs: string | null;
  date: string;
  days?: number;
  netSales: string;
  operatingExpenses: string;
  operatingResult: string | null;
  salesCount: number;
  to?: string;
  unknownDays?: number;
}

/** One sale of 20,00 a day; with `costed` false no day has its cost, so no day has a result. */
function daily(from: string, to: string, costed: boolean): Line[] {
  const out: Line[] = [];
  for (
    let moment = Date.parse(`${from}T00:00:00Z`);
    moment <= Date.parse(`${to}T00:00:00Z`);
    moment += 86_400_000
  ) {
    out.push({
      costs: costed ? "5.00" : null,
      date: new Date(moment).toISOString().slice(0, 10),
      netSales: "20.00",
      operatingExpenses: "0.00",
      operatingResult: costed ? "15.00" : null,
      salesCount: 1,
    });
  }
  return out;
}

const MONTHS: Line[] = [
  ["2026-07-01", "2026-07-31"],
  ["2026-08-01", "2026-08-31"],
  ["2026-09-01", "2026-09-30"],
].map(([date, to]) => ({
  costs: "5.00",
  date: date as string,
  days: 30,
  netSales: "20.00",
  operatingExpenses: "0.00",
  operatingResult: "15.00",
  salesCount: 1,
  to: to as string,
  unknownDays: 0,
}));

/** With `costed` false the cost of the goods is unknown in every line: the server's result card is then the sales. */
function summary(
  from: string,
  to: string,
  lines: Line[],
  costed = true
): StoredPeriodSummary {
  return {
    cards: {
      marginPercent: "70.00",
      netSales: "460.00",
      operatingResult: costed ? "345.00" : "460.00",
      salesCount: 23,
      ticket: "20.00",
    },
    daily: lines,
    generatedAt: "2026-10-23T15:00:00.000Z",
    period: { from, to },
    quality: {
      itemLines: 23,
      itemLinesWithUnknownCost: costed ? 0 : 23,
      level: costed ? "complete" : "partial",
    },
  } as unknown as StoredPeriodSummary;
}

function figures(costed = true): HomeFigures {
  return {
    before: summary(
      "2026-09-01",
      "2026-09-30",
      daily("2026-09-01", "2026-09-30", true)
    ),
    month: summary(
      "2026-10-01",
      "2026-10-31",
      daily("2026-10-01", TODAY, costed),
      costed
    ),
    today: TODAY,
  };
}

function periodPart(value: StoredPeriodSummary): MonthPart {
  return {
    kind: "period",
    source: {
      comparison: null,
      kind: "period",
      salesComparison: null,
      summary: value,
      today: TODAY,
    },
  };
}

const uncostedSeptember = () =>
  periodPart(
    summary(
      "2026-09-01",
      "2026-09-30",
      daily("2026-09-01", "2026-09-30", false),
      false
    )
  );

function resultCard(): string {
  return (
    document.getElementById("home-result")?.closest("[data-kpi]")
      ?.textContent ?? ""
  );
}

const control = (name: string) => screen.queryByRole("slider", { name });

afterEach(cleanup);

describe("o Resultado sem nenhum custo informado", () => {
  it("no mês, a linha de apoio diz a causa", () => {
    render(<KpiCards figures={figures(false)} />);
    expect(resultCard()).toContain("Sem custo informado");
  });

  it("num período escolhido, diz a causa e não mostra as vendas como se fossem o resultado", () => {
    render(<KpiCards figures={figures()} month={uncostedSeptember()} />);
    expect(resultCard()).toContain("Sem custo informado");
    expect(resultCard()).toContain("sem valor");
    expect(resultCard()).not.toContain("460,00");
  });
});

describe("o que cada controle de dias diz que mostra", () => {
  it("num período de dias, a soma é por dia", () => {
    render(
      <KpiCards
        figures={figures()}
        month={periodPart(
          summary(
            "2026-09-01",
            "2026-09-30",
            daily("2026-09-01", "2026-09-30", true)
          )
        )}
      />
    );
    expect(control("Vendas do período, acumulado por dia")).not.toBeNull();
  });

  it("num período longo, somado por mês, diz por mês", () => {
    render(
      <KpiCards
        figures={figures()}
        month={periodPart(summary("2026-07-01", "2026-09-30", MONTHS))}
      />
    );
    expect(control("Vendas do período, acumulado por mês")).not.toBeNull();
    expect(control("Resultado estimado, acumulado por mês")).not.toBeNull();
    expect(control("Ticket médio, por mês do período")).not.toBeNull();
  });
});

describe("enquanto o período escolhido é lido", () => {
  it("o leitor de tela é avisado", () => {
    render(<KpiCards figures={figures()} month={{ kind: "loading" }} />);
    expect(screen.getByRole("status").textContent).toBe(
      "Carregando o período…"
    );
  });
});
