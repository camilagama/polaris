import type { SaleListEntryReadModel } from "@polaris/contracts";
import { foldText, searchWords } from "../lib/fold-text";
import {
  HISTORY_QUERY_MAX,
  type HistoryFilters,
  type SalePage,
} from "./sale-history-model";

function matches(sale: SaleListEntryReadModel, filters: HistoryFilters) {
  if (filters.from !== "" && sale.occurredOn < filters.from) {
    return false;
  }
  if (filters.to !== "" && sale.occurredOn > filters.to) {
    return false;
  }
  if (filters.status === "confirmed" && sale.status !== "confirmed") {
    return false;
  }
  if (filters.status === "cancelled" && sale.status !== "cancelled") {
    return false;
  }
  if (filters.status === "with_returns" && !sale.hasReturns) {
    return false;
  }
  if (filters.customerId) {
    return sale.customerId === filters.customerId;
  }
  const name = foldText(sale.customerName ?? "");
  return searchWords(filters.customer.trim().slice(0, HISTORY_QUERY_MAX)).every(
    (word) => name.includes(foldText(word))
  );
}

/**
 * The sale history read from this device (no connection): the most recent sales
 * the server confirmed or cancelled, which the device keeps (the last 100,
 * refreshed on every sync that touches a sale), filtered like the server does.
 * The text search over the items sold is not available here (the local row
 * carries the label of the first item only), and neither is the detail of a
 * sale.
 */
export function filterLocalSales(
  rows: readonly SaleListEntryReadModel[],
  filters: HistoryFilters
): SalePage {
  const sales = rows
    .filter((sale) => matches(sale, filters))
    .sort(
      (a, b) =>
        b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id)
    );
  return { hasMore: false, sales };
}
