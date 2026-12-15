import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultChart } from "./result-chart";
import { addDays } from "./result-period";

/**
 * The note of a day of "Vendas × custos por dia" has two readers: the eye, which sees the tooltip (an amount hidden by
 * the eye of the screen reads "R$ ••••"), and the screen reader, which gets the same note with "valor escondido" in
 * place of each amount. With the amounts visible the note is read as it is written, amounts included; hiding them must
 * not take a note without an amount out of the screen reader either.
 */

// the drawing is lazy and the markup of the server has only its placeholder: what the screen hands the chart for the
// eye (`readingNote`) and for the screen reader (`spokenNote`) is copied into attributes of an element beside the real one
const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

vi.mock("../ui/charts/on-demand", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../ui/charts/on-demand")>();
  return {
    ...original,
    OnDemandAreaChart: (
      props: Parameters<typeof original.OnDemandAreaChart>[0]
    ) => (
      <>
        <original.OnDemandAreaChart {...props} />
        <i
          data-seen-notes={props.data
            .map((_, index) => props.readingNote?.(index) ?? "")
            .join("|")}
          data-spoken-notes={props.data
            .map((_, index) => props.spokenNote?.(index) ?? "")
            .join("|")}
        />
      </>
    ),
  };
});

const ZONE = "America/Sao_Paulo";
// October 2026 read on the 25th at noon of the store
const READ = "2026-10-25T15:00:00.000Z";

/** October with every cost known and 18,00 of expenses of the period on the 1st: the 1st is the best day and says so. */
function october(): StoredPeriodSummary {
  return {
    cards: {
      items: 25,
      marginPercent: "41.20",
      netSales: "1250.00",
      operatingResult: "1000.00",
      salesCount: 25,
      ticket: "50.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "250.00",
      commercialSurcharges: "0.00",
      contributionMargin: "1000.00",
      discounts: "0.00",
      estimatedOperatingResult: "1000.00",
      grossProfit: "1000.00",
      grossSales: "1250.00",
      linkedExpenses: "0.00",
      netSales: "1250.00",
      operatingExpenses: "18.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: Array.from({ length: 31 }, (_, index) => {
      const sold = index < 25;
      return {
        costs: sold ? "10.00" : "0.00",
        date: addDays("2026-10-01", index),
        netSales: sold ? "50.00" : "0.00",
        operatingExpenses: index === 0 ? "18.00" : "0.00",
        operatingResult: sold ? "40.00" : "0.00",
        salesCount: sold ? 1 : 0,
      };
    }),
    generatedAt: READ,
    period: { from: "2026-10-01", to: "2026-10-31" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 25,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 25,
    },
  } as StoredPeriodSummary;
}

const SEEN = /data-seen-notes="([^"]*)"/;
const SPOKEN = /data-spoken-notes="([^"]*)"/;

/** The notes of the days drawn as the eye reads them and as the screen reader does, with the amounts hidden or not. */
function notes(hidden: boolean): { seen: string[]; spoken: string[] } {
  hiddenValues.hidden = hidden;
  try {
    const markup = renderToStaticMarkup(
      <ResultChart source="server" summary={october()} timezone={ZONE} />
    );
    return {
      seen: (SEEN.exec(markup)?.[1] ?? "").split("|"),
      spoken: (SPOKEN.exec(markup)?.[1] ?? "").split("|"),
    };
  } finally {
    hiddenValues.hidden = false;
  }
}

describe("the note of a day for the screen reader", () => {
  it("reads the note of the best day as written, amount included, while the amounts are visible", () => {
    const { seen, spoken } = notes(false);
    expect(seen[0]).toBe("inclui R$ 18,00 de despesas do período · melhor dia");
    expect(spoken[0]).toBe(
      "inclui R$ 18,00 de despesas do período · melhor dia"
    );
  });

  it("says 'valor escondido' for the amount and keeps the rest of the note while they are hidden", () => {
    const { seen, spoken } = notes(true);
    expect(spoken[0]).toBe(
      "inclui valor escondido de despesas do período · melhor dia"
    );
    // the eye has its own mask: the two readers are not handed the same text
    expect(seen[0]).toBe("inclui R$ •••• de despesas do período · melhor dia");
  });

  it.each([false, true])(
    "has no note for a day without one (amounts hidden: %s)",
    (hidden) => {
      const { seen, spoken } = notes(hidden);
      // one entry per day drawn, the same count for both readers
      expect(spoken.length).toBeGreaterThan(1);
      expect(spoken).toHaveLength(seen.length);
      expect(spoken.slice(1).every((note) => note === "")).toBe(true);
      expect(seen.slice(1).every((note) => note === "")).toBe(true);
    }
  );
});
