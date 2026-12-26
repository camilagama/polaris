import {
  EARLIEST_EXPENSE_MONTH,
  monthBounds,
  monthOfDay,
} from "./expense-model";

const MONTH_PARAMETER = "mes";

/**
 * Despesas on the month of the period, when the period fits in one month that is not the store's current one;
 * otherwise the address of the menu, which follows the current month.
 */
export function expensesAddressOfPeriod(
  period: { from: string; to: string },
  storeToday: string
): string {
  const month = monthOfDay(period.from);
  return month === monthOfDay(period.to) && month !== monthOfDay(storeToday)
    ? `/expenses?${MONTH_PARAMETER}=${month}`
    : "/expenses";
}

/** The month the address asks for, or null when it asks for none that Despesas can show. */
export function requestedExpenseMonth(search: string): string | null {
  const month = new URLSearchParams(search).get(MONTH_PARAMETER);
  return month !== null &&
    monthBounds(month) !== null &&
    month >= EARLIEST_EXPENSE_MONTH
    ? month
    : null;
}

/** The path, query and hash of `href` with no month asked for. */
export function addressWithoutExpenseMonth(href: string): string {
  const url = new URL(href, "https://polaris.invalid");
  url.searchParams.delete(MONTH_PARAMETER);
  return `${url.pathname}${url.search}${url.hash}`;
}
