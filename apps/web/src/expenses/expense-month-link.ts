import {
  EARLIEST_EXPENSE_MONTH,
  monthBounds,
  monthOfDay,
} from "./expense-model";

const MONTH_PARAMETER = "mes";
const NEW_PARAMETER = "nova";

/** Despesas with the form of a new expense already open. */
export const NEW_EXPENSE_ADDRESS = `/expenses?${NEW_PARAMETER}=1`;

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

export function requestedExpenseMonth(search: string): string | null {
  const month = new URLSearchParams(search).get(MONTH_PARAMETER);
  return month !== null &&
    monthBounds(month) !== null &&
    month >= EARLIEST_EXPENSE_MONTH
    ? month
    : null;
}

export function requestsNewExpense(search: string): boolean {
  return new URLSearchParams(search).get(NEW_PARAMETER) === "1";
}

/** `href` without what a link asked of Despesas, which is read once. */
export function addressWithoutExpenseRequest(href: string): string {
  const url = new URL(href, "https://polaris.invalid");
  url.searchParams.delete(MONTH_PARAMETER);
  url.searchParams.delete(NEW_PARAMETER);
  return `${url.pathname}${url.search}${url.hash}`;
}
