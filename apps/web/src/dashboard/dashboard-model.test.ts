import { describe, expect, it } from "vitest";
import { monthBounds, shiftMonth } from "../expenses/expense-model";
import {
  chainRows,
  EMPTY_VALUE,
  formatLastConfirmed,
  formatPercentOrDash,
  formatUpdatedAt,
  isIncompleteEstimate,
  offlineCopyNotice,
  type PeriodChain,
  type PeriodQuality,
  qualityMessages,
  qualitySummary,
  qualityView,
} from "./dashboard-model";

const completeQuality: PeriodQuality = {
  anticipationFeesUnknown: 0,
  itemLines: 4,
  itemLinesWithUnknownCost: 0,
  level: "complete",
  linkedExpenses: 1,
  missing: [],
  operatingExpenses: 2,
  processingFeesUnknown: 0,
  salesCount: 3,
};

const chain: PeriodChain = {
  anticipationFees: "0.00",
  cogs: "60.00",
  commercialSurcharges: "5.00",
  contributionMargin: "68.50",
  discounts: "10.00",
  estimatedOperatingResult: "-12.30",
  grossProfit: "70.00",
  grossSales: "150.00",
  linkedExpenses: "2.00",
  netSales: "130.00",
  operatingExpenses: "80.80",
  processingFees: "4.50",
  returns: "10.00",
};

describe("a month and its days", () => {
  it("gives the first and last day of the month the report reads", () => {
    expect(monthBounds("2026-10")).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(monthBounds("2028-02")).toEqual({
      from: "2028-02-01",
      to: "2028-02-29",
    });
  });

  it("moves between months across the year", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });
});

describe("formatPercentOrDash", () => {
  it("formats a percent with a decimal comma", () => {
    expect(formatPercentOrDash("72.50")).toBe("72,50%");
    expect(formatPercentOrDash("100.00")).toBe("100,00%");
    expect(formatPercentOrDash("-3.20")).toBe("\u22123,20%");
    expect(formatPercentOrDash("5")).toBe("5,00%");
    expect(formatPercentOrDash("1234.50")).toBe("1.234,50%");
  });

  it("writes a negative percent with the minus sign of the amounts, never the hyphen", () => {
    expect(formatPercentOrDash("-19.28")).toBe("\u221219,28%");
    expect(formatPercentOrDash("-1234.5")).toBe("\u22121.234,50%");
    expect(formatPercentOrDash("-19.28")).not.toContain("-");
    expect(formatPercentOrDash("0.00")).toBe("0,00%");
  });

  it("shows a dash for no value and keeps text that is not a number", () => {
    expect(formatPercentOrDash(null)).toBe(EMPTY_VALUE);
    expect(formatPercentOrDash("n/a")).toBe("n/a");
  });
});

describe("formatUpdatedAt", () => {
  const readAt = "2026-10-14T15:30:00.000Z";

  it("says only the time on the store's day, in the organization's zone", () => {
    expect(formatUpdatedAt(readAt, "UTC", "2026-10-14")).toBe("às 15:30");
    expect(formatUpdatedAt(readAt, "America/Sao_Paulo", "2026-10-14")).toBe(
      "às 12:30"
    );
  });

  it("adds the organization's calendar day when the read is of another day, not the UTC one", () => {
    expect(
      formatUpdatedAt(
        "2026-10-14T02:05:00.000Z",
        "America/Sao_Paulo",
        "2026-10-14"
      )
    ).toBe("em 13/10/2026 às 23:05");
    expect(formatUpdatedAt(readAt, "UTC", "2026-10-15")).toBe(
      "em 14/10/2026 às 15:30"
    );
  });

  it("has no text for a time it cannot read", () => {
    expect(formatUpdatedAt("not a time", "UTC", "2026-10-14")).toBeNull();
  });
});

describe("formatLastConfirmed", () => {
  it("says the date and time of the copy the device kept, in the organization's zone", () => {
    expect(
      formatLastConfirmed("2026-10-14T15:30:00.000Z", "America/Sao_Paulo")
    ).toBe("Último resultado confirmado: 14/10/2026,\u00a012:30");
  });
});

describe("offlineCopyNotice", () => {
  const readAt = "2026-10-14T15:30:00.000Z";

  it("names the confirmed result it shows and what is not in it", () => {
    expect(offlineCopyNotice(readAt, "America/Sao_Paulo", 0)).toEqual({
      pending: null,
      summary:
        "Mostrando o último resultado confirmado, de 14/10/2026 às 12:30. Vendas e despesas feitas depois, ou ainda não enviadas deste aparelho, não estão nestes números.",
    });
  });

  it("counts the operations kept on the device, which never enter the result", () => {
    expect(offlineCopyNotice(readAt, "UTC", 3).pending).toBe(
      "Há 3 alterações guardadas neste aparelho que ainda não entram no resultado."
    );
    expect(offlineCopyNotice(readAt, "UTC", 1).pending).toBe(
      "Há 1 alteração guardada neste aparelho que ainda não entra no resultado."
    );
    expect(offlineCopyNotice(readAt, "UTC", 1272).pending).toBe(
      "Há 1.272 alterações guardadas neste aparelho que ainda não entram no resultado."
    );
  });
});

describe("qualityMessages", () => {
  it("names each missing input with its count, in the server's order", () => {
    expect(
      qualityMessages({
        ...completeQuality,
        anticipationFeesUnknown: 1,
        itemLinesWithUnknownCost: 3,
        level: "partial",
        missing: [
          "unknown_cost",
          "unknown_processing_fee",
          "unknown_anticipation_fee",
          "no_expenses",
        ],
        processingFeesUnknown: 2,
      })
    ).toEqual([
      "3 linhas de itens vendidos sem custo conhecido: o custo delas não entrou no CMV.",
      "2 vendas sem taxa de processamento conhecida: as vendas entram nos totais, mas as taxas delas ficaram fora do cálculo.",
      "1 venda com antecipação sem taxa conhecida: a venda entra nos totais, mas a taxa dela ficou fora do cálculo.",
      "Nenhuma despesa registrada neste período: o resultado pode estar acima do real.",
    ]);
  });

  it("groups the thousands in each count", () => {
    expect(
      qualityMessages({
        ...completeQuality,
        anticipationFeesUnknown: 1272,
        itemLinesWithUnknownCost: 1272,
        level: "partial",
        missing: [
          "unknown_cost",
          "unknown_processing_fee",
          "unknown_anticipation_fee",
        ],
        processingFeesUnknown: 1272,
      })
    ).toEqual([
      "1.272 linhas de itens vendidos sem custo conhecido: o custo delas não entrou no CMV.",
      "1.272 vendas sem taxa de processamento conhecida: as vendas entram nos totais, mas as taxas delas ficaram fora do cálculo.",
      "1.272 vendas com antecipação sem taxa conhecida: as vendas entram nos totais, mas as taxas delas ficaram fora do cálculo.",
    ]);
  });

  it("uses the singular for one", () => {
    expect(
      qualityMessages({
        ...completeQuality,
        itemLinesWithUnknownCost: 1,
        level: "partial",
        missing: ["unknown_cost"],
      })
    ).toEqual([
      "1 linha de item vendido sem custo conhecido: o custo dela não entrou no CMV.",
    ]);
  });

  it("says there are no sales", () => {
    expect(
      qualityMessages({
        ...completeQuality,
        level: "no_data",
        missing: ["no_sales"],
        salesCount: 0,
      })
    ).toEqual(["Sem vendas neste período."]);
  });

  it("has nothing to say when nothing is missing", () => {
    expect(qualityMessages(completeQuality)).toEqual([]);
  });
});

describe("qualityView", () => {
  it("is quiet when the data is complete", () => {
    expect(qualityView(completeQuality)).toEqual({
      messages: [],
      title: "Dados completos para este período",
      tone: "complete",
    });
    expect(isIncompleteEstimate(completeQuality)).toBe(false);
  });

  it("does not hide that a complete period has expenses only", () => {
    const view = qualityView({ ...completeQuality, salesCount: 0 });
    expect(view.tone).toBe("complete");
    expect(view.messages).toEqual([
      "Sem vendas neste período: só as despesas entraram no resultado.",
    ]);
  });

  it("warns when the estimate is partial", () => {
    const partial: PeriodQuality = {
      ...completeQuality,
      level: "partial",
      missing: ["no_expenses"],
      operatingExpenses: 0,
    };
    const view = qualityView(partial);
    expect(view.tone).toBe("partial");
    expect(view.title).toBe("Estimativa incompleta");
    expect(view.messages).toHaveLength(1);
    expect(isIncompleteEstimate(partial)).toBe(true);
  });
});

describe("qualitySummary", () => {
  const partial = (overrides: Partial<PeriodQuality>): PeriodQuality => ({
    ...completeQuality,
    level: "partial",
    ...overrides,
  });

  it("counts what is missing in one sentence, with the thousands grouped", () => {
    expect(
      qualitySummary(
        partial({
          itemLinesWithUnknownCost: 262,
          missing: ["unknown_cost", "unknown_processing_fee"],
          processingFeesUnknown: 1272,
        })
      )
    ).toBe(
      "Estimativa incompleta: 262 itens sem custo e 1.272 vendas sem taxa."
    );
  });

  it("says one in the singular and lists three as a, b e c", () => {
    expect(
      qualitySummary(
        partial({
          itemLinesWithUnknownCost: 1,
          missing: ["unknown_cost", "unknown_anticipation_fee", "no_expenses"],
          anticipationFeesUnknown: 2,
        })
      )
    ).toBe(
      "Estimativa incompleta: 1 item sem custo, 2 vendas com antecipação sem taxa e nenhuma despesa registrada."
    );
  });

  it("is null with nothing countable, so the screen falls back to the title", () => {
    expect(qualitySummary(partial({ missing: ["no_sales"] }))).toBeNull();
    expect(qualitySummary(completeQuality)).toBeNull();
  });
});

describe("chainRows", () => {
  it("follows the chain from gross sales to the estimated result", () => {
    const rows = chainRows(chain, completeQuality);
    expect(rows.map((row) => row.id)).toEqual([
      "grossSales",
      "discounts",
      "returns",
      "netSales",
      "cogs",
      "grossProfit",
      "commercialSurcharges",
      "processingFees",
      "anticipationFees",
      "linkedExpenses",
      "contributionMargin",
      "operatingExpenses",
      "estimatedOperatingResult",
    ]);
    expect(rows.map((row) => row.kind)).toEqual([
      "line",
      "line",
      "line",
      "subtotal",
      "line",
      "subtotal",
      "line",
      "line",
      "line",
      "line",
      "subtotal",
      "line",
      "result",
    ]);
  });

  it("formats each value and marks a negative result", () => {
    const rows = chainRows(chain, completeQuality);
    const result = rows.at(-1);
    expect(result).toMatchObject({
      label: "(=) Resultado operacional estimado",
      negative: true,
      value: "−R$ 12,30",
    });
    expect(rows[0]).toMatchObject({
      label: "Vendas brutas",
      negative: false,
      value: "R$ 150,00",
    });
    expect(rows.filter((row) => row.negative)).toHaveLength(1);
  });

  it("marks on their own line what was left out because it was unknown", () => {
    const rows = chainRows(chain, {
      ...completeQuality,
      anticipationFeesUnknown: 1,
      itemLinesWithUnknownCost: 2,
      level: "partial",
      processingFeesUnknown: 1,
    });
    const notes = Object.fromEntries(rows.map((row) => [row.id, row.note]));
    expect(notes.cogs).toBe("Não inclui 2 itens sem custo conhecido.");
    expect(notes.processingFees).toBe("Não inclui 1 venda sem taxa conhecida.");
    expect(notes.anticipationFees).toBe(
      "Não inclui 1 venda sem taxa conhecida."
    );
    expect(notes.operatingExpenses).toBeNull();
    expect(notes.grossSales).toBeNull();
  });

  it("with no cost of the goods known, the subtotals from the CMV on are a dash with their note and the rest keeps its value", () => {
    const rows = chainRows(chain, {
      ...completeQuality,
      itemLines: 4,
      itemLinesWithUnknownCost: 4,
    });
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
    for (const id of [
      "grossProfit",
      "contributionMargin",
      "estimatedOperatingResult",
    ] as const) {
      expect(byId[id]).toMatchObject({
        negative: false,
        note: "Sem custo conhecido no período.",
        value: "—",
      });
    }
    expect(byId.grossSales?.value).toBe("R$ 150,00");
    expect(byId.netSales?.value).toBe("R$ 130,00");
    expect(byId.cogs).toMatchObject({
      negative: false,
      note: "Nenhum dos 4 itens vendidos tem custo conhecido.",
      value: "—",
    });
  });

  it("with one item sold and no cost known, the CMV says it in the singular", () => {
    const rows = chainRows(chain, {
      ...completeQuality,
      itemLines: 1,
      itemLinesWithUnknownCost: 1,
    });
    expect(rows.find((row) => row.id === "cogs")).toMatchObject({
      note: "O item vendido não tem custo conhecido.",
      value: "—",
    });
  });

  it("with a partial or a full cost the CMV keeps its amount", () => {
    const partial = chainRows(chain, {
      ...completeQuality,
      itemLines: 4,
      itemLinesWithUnknownCost: 3,
    }).find((row) => row.id === "cogs");
    expect(partial).toMatchObject({
      note: "Não inclui 3 itens sem custo conhecido.",
      value: "R$ 60,00",
    });
    const full = chainRows(chain, completeQuality).find(
      (row) => row.id === "cogs"
    );
    expect(full).toMatchObject({ note: null, value: "R$ 60,00" });
  });

  it("notes when no expense was recorded", () => {
    const rows = chainRows(chain, { ...completeQuality, operatingExpenses: 0 });
    expect(rows.find((row) => row.id === "operatingExpenses")?.note).toBe(
      "Nenhuma despesa registrada."
    );
  });
});
