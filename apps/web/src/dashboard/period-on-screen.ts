import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { comparisonPeriod } from "./result-kpis";
import { type Period, samePeriod } from "./result-period";
import type { PeriodSummaryState } from "./use-period-summary";

/** Only the comparison of the figures on screen: never the one of a period still loading. */
export function onScreen<T extends { period: Period }>(
  comparison: T | null,
  shown: Period,
  today: string
): T | null {
  return samePeriod(comparison?.period ?? null, comparisonPeriod(shown, today))
    ? comparison
    : null;
}

/** The summary when the server answered the period asked, with figures; the device's copy and an empty period are not an answer. */
export function answeredSummary(
  state: PeriodSummaryState,
  period: Period
): StoredPeriodSummary | null {
  return state.source === "server" &&
    state.summary !== null &&
    samePeriod(state.summary.period, period) &&
    state.summary.quality.level !== "no_data"
    ? state.summary
    : null;
}
