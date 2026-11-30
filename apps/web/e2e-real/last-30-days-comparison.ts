/**
 * The days the chips of "Últimos 30 dias" compare with, read from the Resultado's own rule. It lives apart from
 * calendar.ts because the journeys import that one, and this one reaches the dashboard code.
 */
import { comparisonPeriod, priorDaysRead } from "../src/dashboard/result-kpis";
import { dayCount } from "../src/dashboard/result-period";
import { addDays, type DayRange } from "./calendar";

/** The days of the period before that the chips read at rest: `comparisonPeriod`, cut by `priorDaysRead`. */
export function last30DaysComparison(today: string): DayRange {
  const period = { from: addDays(today, -29), to: today };
  const prior = comparisonPeriod(period, today);
  if (prior === null) {
    throw new Error(`no comparison period for the 30 days ending ${today}`);
  }
  const read = priorDaysRead(prior, dayCount(period) - 1);
  return { from: prior.from, to: addDays(prior.from, read - 1) };
}
