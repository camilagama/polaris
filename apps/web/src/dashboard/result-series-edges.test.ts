import { describe, expect, it } from "vitest";
import type { StoredDay } from "../lib/period-summary-cache";
import {
  axisMoney,
  costsKnown,
  costsSent,
  hasAnyValue,
  type ResultRow,
  resultSeries,
} from "./result-series";

const day = (date: string, rest: Partial<StoredDay> = {}): StoredDay => ({
  costs: "0.00",
  date,
  netSales: "0.00",
  operatingResult: "0.00",
  salesCount: 0,
  ...rest,
});

const month = (
  date: string,
  to: string,
  rest: Partial<StoredDay> = {}
): StoredDay => day(date, { days: 1, to, unknownDays: 0, ...rest });

const withoutCosts = ({
  costs: _costs,
  operatingResult: _operatingResult,
  ...kept
}: StoredDay): StoredDay => kept;

const row = (rest: Partial<ResultRow> = {}): ResultRow => ({
  costs: "0.00",
  expenses: null,
  key: "2026-10-01",
  label: "01/10",
  netSales: "0.00",
  operatingResult: "0.00",
  salesCount: 0,
  tableLabel: "01/10/2026",
  ...rest,
});

describe("axisMoney nas viradas de faixa", () => {
  it.each([
    [999, "999"],
    [1000, "1.000"],
    [9999, "9.999"],
    [9999.49, "9.999"],
    [9999.5, "10 mil"],
    [999_949, "999,95 mil"],
    [999_950, "1 mi"],
    [1_000_000, "1 mi"],
  ])("%s vira %s", (value, text) => {
    expect(axisMoney(value)).toBe(text);
  });
});

describe("costsKnown e costsSent sem dias", () => {
  it("uma lista vazia não tem custo sabido nem enviado", () => {
    expect(costsKnown([])).toBe(false);
    expect(costsSent([])).toBe(false);
  });
});

describe("dias sem custo sabido", () => {
  it("um dia com custo nulo e outro com resultado nulo contam como desconhecidos", () => {
    const series = resultSeries(
      [
        day("2026-10-01", { costs: null }),
        day("2026-10-02", { operatingResult: null }),
        day("2026-10-03"),
      ],
      "2026-10-03"
    );

    expect(series.days).toEqual({ month: null, total: 3, unknown: 2 });
  });
});

describe("o que vem depois de hoje", () => {
  const today = "2026-10-01";

  it("dias depois de hoje com custo zero não viram linha", () => {
    const series = resultSeries(
      [day("2026-10-01"), day("2026-10-02"), day("2026-10-03")],
      today
    );

    expect(series.afterToday).toBeNull();
  });

  it("dias depois de hoje com algum custo somam o que custam", () => {
    const series = resultSeries(
      [
        day("2026-10-01"),
        day("2026-10-02", { costs: "2.50" }),
        day("2026-10-03", { costs: "3.00" }),
      ],
      today
    );

    expect(series.afterToday).toBe("5.50");
  });

  it("em meses, o custo zero depois de hoje não vira linha", () => {
    const series = resultSeries([month("2026-10-01", "2026-10-01")], today, {
      afterToday: month("2026-10-02", "2026-10-31"),
      granularity: "month",
    });

    expect(series.afterToday).toBeNull();
  });

  it("em meses, o custo depois de hoje volta como está", () => {
    const series = resultSeries([month("2026-10-01", "2026-10-01")], today, {
      afterToday: month("2026-10-02", "2026-10-31", { costs: "7.00" }),
      granularity: "month",
    });

    expect(series.afterToday).toBe("7.00");
  });
});

describe("meses cortados em hoje", () => {
  it("um mês datado hoje entra e um datado amanhã não", () => {
    const series = resultSeries(
      [
        month("2026-09-01", "2026-09-30"),
        month("2026-10-01", "2026-10-01"),
        month("2026-10-02", "2026-10-31"),
      ],
      "2026-10-01",
      { granularity: "month" }
    );

    expect(series.rows.map((item) => item.key)).toEqual(["2026-09", "2026-10"]);
  });
});

describe("custo desenhado", () => {
  const sentOnlyOnOne = [
    withoutCosts(day("2026-10-01")),
    day("2026-10-02", { costs: "3.00" }),
  ];

  it("um servidor antigo num dia não desenha a linha de custo dos outros", () => {
    const series = resultSeries(sentOnlyOnOne, "2026-10-02");

    expect(series.costsSent).toBe(false);
    expect(series.costsDrawn).toBe(false);
  });

  it("em meses, um mês de servidor antigo também não desenha a linha de custo", () => {
    const series = resultSeries(
      [
        withoutCosts(month("2026-09-01", "2026-09-30")),
        month("2026-10-01", "2026-10-02", { costs: "3.00" }),
      ],
      "2026-10-02",
      { granularity: "month" }
    );

    expect(series.costsSent).toBe(false);
    expect(series.costsDrawn).toBe(false);
  });
});

describe("hasAnyValue nas bordas", () => {
  it("uma venda conta mesmo com a linha de custo apagada", () => {
    expect(
      hasAnyValue([row({ costs: "0.00", netSales: "10.00" })], false)
    ).toBe(true);
  });

  it("uma devolução maior que as vendas, com venda líquida negativa, tem valor", () => {
    expect(hasAnyValue([row({ netSales: "-5.00" })], true)).toBe(true);
  });

  it("uma linha toda zerada com custo conhecido não tem valor", () => {
    expect(hasAnyValue([row()], true)).toBe(false);
  });

  it("uma linha zerada com custo desconhecido tem o que mostrar", () => {
    expect(hasAnyValue([row({ costs: null })], true)).toBe(true);
  });
});
