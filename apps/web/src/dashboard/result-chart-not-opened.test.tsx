// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultChart } from "./result-chart";

// the failed import of the chunk takes long on a busy machine
vi.setConfig({ testTimeout: 20_000 });

/** When the chunk of the charts cannot be downloaded, the table of the numbers takes the place of the drawing. */

vi.mock("../ui/charts/charts", () => {
  throw new Error("the chunk could not be downloaded");
});

const day = (date: string) => ({
  costs: "10.00",
  date,
  netSales: "50.00",
  operatingExpenses: "0.00",
  operatingResult: "40.00",
  salesCount: 1,
});

const SUMMARY = {
  cards: { netSales: "100.00" },
  chain: {
    anticipationFees: "0.00",
    cogs: "20.00",
    commercialSurcharges: "0.00",
    linkedExpenses: "0.00",
    operatingExpenses: "0.00",
    processingFees: "0.00",
  },
  daily: [day("2026-10-01"), day("2026-10-02")],
  generatedAt: "2026-10-02T15:00:00.000Z",
  period: { from: "2026-10-01", to: "2026-10-02" },
  quality: {
    anticipationFeesUnknown: 0,
    itemLines: 2,
    itemLinesWithUnknownCost: 0,
    level: "complete",
    linkedExpenses: 0,
    missing: [],
    operatingExpenses: 0,
    processingFeesUnknown: 0,
    salesCount: 2,
  },
} as unknown as StoredPeriodSummary;

afterEach(cleanup);

describe("the chart that does not open", () => {
  it("says so and shows the table of the numbers", async () => {
    render(
      <ResultChart
        source="server"
        summary={SUMMARY}
        timezone="America/Sao_Paulo"
      />
    );

    const table = screen.getByRole("table");
    await waitFor(
      () =>
        expect(
          table
            .closest("[data-chart-data-table]")
            ?.getAttribute("data-chart-data-table")
        ).toBe("visible"),
      { timeout: 15_000 }
    );
    expect(
      screen.getByText(
        "O gráfico não abriu. Os totais estão acima e a tabela, abaixo."
      )
    ).toBeTruthy();
  });
});
