import { useCallback, useMemo } from "react";
import { DateRangePicker } from "@/ui/date-range-picker";
import type { DateRange } from "@/ui/date-values";
import { FilterBar, type FilterField, type FilterRule } from "@/ui/filter-bar";
import { ruleText } from "@/ui/filter-bar-model";
import {
  HISTORY_QUERY_MAX,
  HISTORY_STATUS_FILTERS,
  type HistoryFilters,
  type HistoryStatusFilter,
} from "./sale-history-model";

/** "Todas" is no filter: the choice lists only what narrows the history. */
const STATUS_OPTIONS = HISTORY_STATUS_FILTERS.filter(
  ([value]) => value !== ""
).map(([value, label]) => ({ label, value }));

function isStatusFilter(value: string): value is HistoryStatusFilter {
  return HISTORY_STATUS_FILTERS.some(([status]) => status === value);
}

const FIELD_STATUS = "status";
const FIELD_CUSTOMER = "customer";
const FIELD_QUERY = "query";

interface FiltersProps {
  filters: HistoryFilters;
  /** Without a connection the text search over the items is not available. */
  offline: boolean;
  onChange: (changes: Partial<HistoryFilters>) => void;
  /** "Limpar tudo": the pills and the period, the same as "Limpar filtros" of the empty list. */
  onClearAll: () => void;
  /** The store's day, for the shortcuts of the period; without it the picker reads the device's. */
  today?: string | undefined;
}

/** Beside "Filtrar" the period is its sibling: the same weight and the same ink, with no grey of a placeholder. */
const PERIOD_AS_FILTER_CLASS =
  "[&_button]:font-medium [&_button_span]:text-foreground";

/** The screen has no future days: "Este mês" of its period ends today. */
export const HISTORY_PERIOD_ENDS_TODAY = true;

/** The filters of the screen as the bar's list: one rule per filter in use, in the order the fields are listed. */
export function historyRules(filters: HistoryFilters): FilterRule[] {
  const rules: FilterRule[] = [];
  if (filters.status !== "") {
    rules.push({ fieldId: FIELD_STATUS, value: filters.status });
  }
  if (filters.customer.trim() !== "") {
    rules.push({ fieldId: FIELD_CUSTOMER, value: filters.customer });
  }
  if (filters.query.trim() !== "") {
    rules.push({ fieldId: FIELD_QUERY, value: filters.query });
  }
  return rules;
}

/**
 * The bar's next list as the filters it holds, every one written (a pill taken out is an empty filter). The bar
 * replaces the rule it edits and passes the others on as they were, so `customerId` lives only while the customer's
 * rule is still the one in `shown`: an edited pill, even with the same text, is a search by name.
 */
export function historyFilters(
  rules: readonly FilterRule[],
  shown: readonly FilterRule[] = [],
  customerId?: string
): Pick<HistoryFilters, "customer" | "customerId" | "query" | "status"> {
  const customerRule = rules.find((rule) => rule.fieldId === FIELD_CUSTOMER);
  const status = ruleText(rules, FIELD_STATUS);
  return {
    customer: ruleText(rules, FIELD_CUSTOMER),
    customerId:
      customerRule && shown.includes(customerRule) ? customerId : undefined,
    query: ruleText(rules, FIELD_QUERY),
    status: isStatusFilter(status) ? status : "",
  };
}

/** The fields of the bar, in the order the "Filtrar" menu lists them: the period is the first control of the bar, beside "Filtrar". */
export function historyFields(offline: boolean): FilterField[] {
  return [
    {
      id: FIELD_STATUS,
      label: "Situação",
      options: STATUS_OPTIONS,
      type: "select",
    },
    {
      id: FIELD_CUSTOMER,
      label: "Cliente",
      maxLength: HISTORY_QUERY_MAX,
      placeholder: "Nome do cliente",
      type: "text",
    },
    {
      disabledReason: offline ? "Precisa de conexão" : undefined,
      id: FIELD_QUERY,
      label: "Produto vendido",
      maxLength: HISTORY_QUERY_MAX,
      placeholder: "Nome do produto",
      type: "text",
    },
  ];
}

export function HistoryFiltersBar({
  filters,
  offline,
  onChange,
  onClearAll,
  today,
}: FiltersProps) {
  const fields = useMemo(() => historyFields(offline), [offline]);
  const rules = useMemo(() => historyRules(filters), [filters]);
  const handleChange = useCallback(
    (next: FilterRule[]) =>
      onChange(historyFilters(next, rules, filters.customerId)),
    [filters.customerId, onChange, rules]
  );
  return (
    <FilterBar
      fields={fields}
      label="Filtrar vendas"
      leading={
        <HistoryPeriodPicker
          filters={filters}
          onChange={onChange}
          today={today}
        />
      }
      onChange={handleChange}
      onClearAll={onClearAll}
      value={rules}
    />
  );
}

/**
 * The period of the history, the first control of the filter bar: a range with both ends or none ("Limpar"). A state
 * with one end alone, which only an address could bring, reads as no period.
 */
export function HistoryPeriodPicker({
  filters,
  onChange,
  today,
}: {
  filters: HistoryFilters;
  onChange: (changes: Pick<HistoryFilters, "from" | "to">) => void;
  today?: string | undefined;
}) {
  const value = useMemo(
    () =>
      filters.from !== "" && filters.to !== ""
        ? { from: filters.from, to: filters.to }
        : null,
    [filters.from, filters.to]
  );
  const handleChange = useCallback(
    (range: DateRange | null) =>
      onChange({ from: range?.from ?? "", to: range?.to ?? "" }),
    [onChange]
  );
  return (
    <DateRangePicker
      action={value ? "editar" : undefined}
      className={PERIOD_AS_FILTER_CLASS}
      endsToday={HISTORY_PERIOD_ENDS_TODAY}
      label="Período"
      onValueChange={handleChange}
      today={today}
      value={value}
    />
  );
}
