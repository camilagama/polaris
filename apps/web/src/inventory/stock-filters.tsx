import { type ReactNode, useCallback, useMemo } from "react";
import { FilterBar, type FilterField, type FilterRule } from "@/ui/filter-bar";
import { ruleText, TOGGLE_ON } from "@/ui/filter-bar-model";
import { focusLater } from "../lib/focus";
import type { LowStockThreshold } from "../lib/low-stock";
import {
  STOCK_FILTERS,
  type StockFilter,
  type StockFilters,
  stockFilterChoices,
} from "./stock-list-model";

/** "Todas" is no filter: the choice lists only what narrows the balance. */
function balanceOptions(lowStockThreshold: LowStockThreshold) {
  return stockFilterChoices(lowStockThreshold)
    .filter(([value]) => value !== "all")
    .map(([value, label]) => ({ label, value }));
}

const ALL_BALANCE_VALUES: readonly string[] = STOCK_FILTERS.filter(
  ([value]) => value !== "all"
).map(([value]) => value);

const STOCK_FILTERS_LABEL = "Filtrar estoque";

const FIELD_BALANCE = "balance";
const FIELD_UNKNOWN_COST = "unknown-cost";
const FIELD_ARCHIVED = "archived";

type StockBarFilters = Pick<
  StockFilters,
  "includeArchived" | "stock" | "unknownCost"
>;

function isNarrowingBalance(value: string): value is StockFilter {
  return ALL_BALANCE_VALUES.includes(value);
}

/** The filters of the list as the bar's rules, in the order the fields are listed; the search is not one of them. */
export function stockRules(filters: StockBarFilters): FilterRule[] {
  const rules: FilterRule[] = [];
  if (filters.stock !== "all") {
    rules.push({ fieldId: FIELD_BALANCE, value: filters.stock });
  }
  if (filters.unknownCost) {
    rules.push({ fieldId: FIELD_UNKNOWN_COST, value: TOGGLE_ON });
  }
  if (filters.includeArchived) {
    rules.push({ fieldId: FIELD_ARCHIVED, value: TOGGLE_ON });
  }
  return rules;
}

/** The bar's next list as the three filters the page keeps, every one written (a pill taken out is a filter turned off). */
export function stockFilters(rules: readonly FilterRule[]): StockBarFilters {
  const balance = ruleText(rules, FIELD_BALANCE);
  return {
    includeArchived: ruleText(rules, FIELD_ARCHIVED) === TOGGLE_ON,
    stock: isNarrowingBalance(balance) ? balance : "all",
    unknownCost: ruleText(rules, FIELD_UNKNOWN_COST) === TOGGLE_ON,
  };
}

/** The fields of the bar, in the order the "Filtrar" menu lists them. The average cost is only known with a connection. */
export function stockFields(
  offline: boolean,
  lowStockThreshold: LowStockThreshold = null
): FilterField[] {
  return [
    {
      id: FIELD_BALANCE,
      label: "Saldo",
      options: balanceOptions(lowStockThreshold),
      type: "select",
    },
    {
      disabledReason: offline ? "Só com conexão" : undefined,
      id: FIELD_UNKNOWN_COST,
      label: "Custo desconhecido",
      pillText: "Custo desconhecido",
      type: "toggle",
    },
    {
      id: FIELD_ARCHIVED,
      label: "Incluir arquivados",
      pillText: "Arquivados incluídos",
      type: "toggle",
    },
  ];
}

function focusFilterButton() {
  document
    .querySelector<HTMLElement>(
      `[aria-label="${STOCK_FILTERS_LABEL}"] [data-slot="filter-add"]`
    )
    ?.focus();
}

/** "Filtrar" takes the focus when the control that had it left the screen with the pills ("Limpar filtros" of the empty list). */
export function focusStockFilterAfterClear() {
  focusLater(focusFilterButton);
}

interface StockFiltersBarProps {
  /** The list failed to load: the search and the filter wait for the retry. */
  disabled?: boolean;
  disabledReasonId?: string | undefined;
  filters: StockFilters;
  /** The search box of the list, on the line of "Filtrar". */
  leading: ReactNode;
  /** The limit of Baixo while the warning is on; the choice "Baixo" is listed only then. */
  lowStockThreshold?: LowStockThreshold;
  /** Without a connection the filter by cost is not available. */
  offline: boolean;
  onChange: (changes: Partial<StockFilters>) => void;
}

/** The criteria besides the search, on the bar of the project: the Histórico filters the same way. */
export function StockFiltersBar({
  disabled = false,
  disabledReasonId,
  filters,
  leading,
  lowStockThreshold = null,
  offline,
  onChange,
}: StockFiltersBarProps) {
  const fields = useMemo(
    () => stockFields(offline, lowStockThreshold),
    [lowStockThreshold, offline]
  );
  const { includeArchived, stock, unknownCost } = filters;
  const rules = useMemo(
    () => stockRules({ includeArchived, stock, unknownCost }),
    [includeArchived, stock, unknownCost]
  );
  const handleChange = useCallback(
    (next: FilterRule[]) => onChange(stockFilters(next)),
    [onChange]
  );
  return (
    <FilterBar
      disabled={disabled}
      disabledReasonId={disabledReasonId}
      fields={fields}
      label={STOCK_FILTERS_LABEL}
      leading={leading}
      onChange={handleChange}
      value={rules}
    />
  );
}
