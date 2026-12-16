import type { ExpenseReadModel } from "@polaris/contracts";
import {
  type ComponentProps,
  type FocusEvent,
  useCallback,
  useEffect,
  useRef,
} from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/ui/dropdown-menu";
import { ListBlock } from "@/ui/list-block";
import { ListTotalFigureSkeleton } from "@/ui/list-total-footer";
import { ListNoResult } from "@/ui/list-notice";
import { Money } from "@/ui/money";
import { RowMenu } from "@/ui/row-menu";
import { RowSkeleton } from "@/ui/skeleton";
import { H2_CLASS } from "@/ui/title-class";
import { useMediaQuery } from "@/lib/use-mobile";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import { quantityText } from "../lib/count-text";
import { formatBrlAmount, formatCalendarDate } from "../lib/format";
import { sumBrlAmounts } from "../lib/sum-brl";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { LoadError } from "./expense-fields";
import { formatMonthLabel } from "./expense-model";
import type { ExpenseFilters, ExpenseListState } from "./use-expense-list";
import { SUPPORT_CLASS } from "@/ui/title-class";

function countLabel(count: number): string {
  return quantityText(count, "despesa", "despesas");
}

function loadedCountLabel(count: number, hasMore: boolean): string {
  return `${countLabel(count)}${hasMore ? " · há mais" : ""}`;
}

interface PeriodTotalProps {
  filters: ExpenseFilters;
  state: ExpenseListState;
}

/** The "Total do período" comes from the server: it covers every page, not only what is loaded. It is the first line of the panel. */
function PeriodTotal({ filters, state }: PeriodTotalProps) {
  const showTotal = !state.isLoading || state.expenses.length > 0;
  return (
    <>
      <div className="grid gap-0.5">
        <p className={cn(SUPPORT_CLASS, "font-medium")}>
          Total do período
          {filters.status === "voided" ? " (anuladas)" : ""}
        </p>
        <div
          className={cn(
            "min-h-[2.125rem] touch:min-h-[1.9375rem] font-semibold text-foreground",
            !showTotal && "flex items-center"
          )}
        >
          {showTotal ? (
            <Money size="lg" text={formatBrlAmount(state.total)} />
          ) : (
            <>
              <span className="sr-only">Lendo…</span>
              <ListTotalFigureSkeleton />
            </>
          )}
        </div>
      </div>
      <span className="sr-only"> em {formatMonthLabel(filters.month)}</span>
    </>
  );
}

/** The complement of Tailwind's `min-[30rem]`, so no fractional width falls between the two layouts. */
const NARROW_ROW_QUERY = "not all and (min-width: 30rem)";

/**
 * From 30 rem the buttons of a row have a fixed width (12 rem, enough for "Editar" and its menu and for
 * "Reativando…"), so the figures end in the same x on every row. The total ends there too: the buttons, the 12 px gap
 * of the row and the edge of the panel, as padding on the right. The `md:` copy stays: the panel has its own `md:px-4`,
 * which would win over the `min-[30rem]` one from 48 rem.
 */
const ACTIONS_WIDTH = "min-[30rem]:w-48";
const TOTAL_UNDER_VALUES =
  "min-[30rem]:pr-[calc(12rem+0.75rem+0.625rem)] md:pr-[calc(12rem+0.75rem+1rem)]";

/**
 * The total of the rows loaded, last in the panel: the sum the eye does down the column. The "Total do período"
 * above is the server's and covers every page; this one is what is on the screen, so it is drawn only while
 * "Carregar mais" is pending and the two differ (the count says "há mais", as the sales history does). With every
 * page loaded it would say the same figure twice under two names.
 */
function loadedTotal(state: ExpenseListState) {
  if (state.nextCursor === null) {
    return null;
  }
  const unknown = state.isLoading && state.expenses.length === 0;
  const sum = sumBrlAmounts(state.expenses.map((expense) => expense.amount));
  let value: string | null = "—";
  if (unknown) {
    value = null;
  } else if (sum !== null) {
    value = formatBrlAmount(sum);
  }
  return (
    <ListBlock.Total
      className={TOTAL_UNDER_VALUES}
      count={
        unknown
          ? ""
          : loadedCountLabel(state.expenses.length, state.nextCursor !== null)
      }
      value={value}
      valueLoading={unknown}
    />
  );
}

interface VoidMenuProps {
  /** Where the row does not draw "Editar" as a button. */
  editInMenu: boolean;
  expense: ExpenseReadModel;
  isBusy: boolean;
  onEdit: (expense: ExpenseReadModel) => void;
  onVoid: (expense: ExpenseReadModel) => void;
}

/**
 * The "…" menu of a row: "Anular", the one destructive action, and, below 30 rem, "Editar", which the row does not
 * draw as a button there so the line keeps the description, the amount and one control (the item is not drawn at all
 * from 30 rem: hidden by CSS it would still take the first highlight of the keyboard). Without a connection "Anular"
 * stays in the menu, off, with its reason.
 */
function VoidMenu({
  editInMenu,
  expense,
  isBusy,
  onEdit,
  onVoid,
}: VoidMenuProps) {
  const online = useConnectionOnline();
  const handleVoid = useCallback(() => {
    if (online) {
      onVoid(expense);
    }
  }, [expense, online, onVoid]);
  const handleEdit = useCallback(() => onEdit(expense), [expense, onEdit]);
  return (
    <RowMenu
      disabled={isBusy}
      label={`Mais ações para ${expense.description}`}
      triggerProps={{ "data-expense-menu": "" }}
    >
      {editInMenu ? (
        <>
          <DropdownMenuItem
            aria-label={`Editar despesa ${expense.description}`}
            onClick={handleEdit}
          >
            Editar
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      ) : null}
      <DropdownMenuItem
        {...connectionControlProps(online)}
        aria-label={`Anular despesa ${expense.description}`}
        closeOnClick={online}
        onClick={handleVoid}
        variant="destructive"
      >
        Anular
      </DropdownMenuItem>
    </RowMenu>
  );
}

interface ExpenseRowProps {
  /** Below 30 rem: "Editar" is the first item of the "…" menu, not a button. */
  narrow: boolean;
  busyKey: string | null;
  expense: ExpenseReadModel;
  onEdit: (expense: ExpenseReadModel) => void;
  onRestore: (expense: ExpenseReadModel) => void;
  onVoid: (expense: ExpenseReadModel) => void;
}

function ExpenseRow({
  busyKey,
  expense,
  narrow,
  onEdit,
  onRestore,
  onVoid,
}: ExpenseRowProps) {
  const voided = expense.status === "voided";
  const handleEdit = useCallback(() => onEdit(expense), [expense, onEdit]);
  const online = useConnectionOnline();
  const handleRestore = useCallback(
    () => onRestore(expense),
    [expense, onRestore]
  );
  const isBusy = busyKey !== null;
  const voiding = busyKey === `void:${expense.id}`;
  const restoring = busyKey === `restore:${expense.id}`;

  return (
    <ListBlock.Row
      className="grid items-stretch gap-x-4 gap-y-2 min-[30rem]:grid-cols-[minmax(0,1fr)_auto] min-[30rem]:items-center"
      data-expense-id={expense.id}
    >
      <div className="grid min-w-0 gap-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className={cn(H2_CLASS, voided && "text-muted-foreground")}>
            {expense.description}
          </h3>
          {voided ? <Badge variant="secondary">Anulada</Badge> : null}
          {expense.recurringRuleId ? <Badge>Recorrente</Badge> : null}
        </div>
        <p className={cn(SUPPORT_CLASS, "[overflow-wrap:anywhere]")}>
          {expense.categoryName} · {formatCalendarDate(expense.competenceOn)}
          {expense.payee ? ` · ${expense.payee}` : ""}
        </p>
        {voiding && !voided ? (
          <p className={SUPPORT_CLASS} role="status">
            Anulando…
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 min-[30rem]:justify-end">
        <p
          className={cn(
            "font-medium",
            voided && "text-muted-foreground line-through"
          )}
        >
          <Money size="md" text={formatBrlAmount(expense.amount)} />
        </p>
        <div
          className={cn(
            "ml-auto flex items-center justify-end gap-2 touch:gap-3",
            ACTIONS_WIDTH
          )}
        >
          {voided ? (
            <Button
              {...connectionControlProps(online)}
              aria-label={`Reativar despesa ${expense.description}`}
              disabled={isBusy}
              onClick={handleRestore}
              size="sm"
              type="button"
              variant="outline"
            >
              {restoring ? "Reativando…" : "Reativar"}
            </Button>
          ) : (
            <>
              {narrow ? null : (
                <Button
                  aria-label={`Editar despesa ${expense.description}`}
                  data-expense-edit=""
                  disabled={isBusy}
                  onClick={handleEdit}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Editar
                </Button>
              )}
              <VoidMenu
                editInMenu={narrow}
                expense={expense}
                isBusy={isBusy}
                onEdit={onEdit}
                onVoid={onVoid}
              />
            </>
          )}
        </div>
      </div>
    </ListBlock.Row>
  );
}

interface LoadMoreTitleFocus {
  onBlur: (event: FocusEvent<HTMLElement>) => void;
  onFocus: () => void;
}

interface ExpenseListProps {
  busyKey: string | null;
  filters: ExpenseFilters;
  onClearFilters: () => void;
  onEdit: (expense: ExpenseReadModel) => void;
  onLoadMore: () => void;
  onRestore: (expense: ExpenseReadModel) => void;
  onRetry: () => void;
  onVoid: (expense: ExpenseReadModel) => void;
  /** The focus handlers of "Carregar mais": the page sends the focus to its title when the button leaves with no new row. */
  loadMoreFocus?: LoadMoreTitleFocus;
  /** The focus handlers of the retry button: the page sends the focus to its title when the notice leaves. */
  retryFocus?: Pick<ComponentProps<typeof LoadError>, "onBlur" | "onFocus">;
  state: ExpenseListState;
}

/**
 * "Carregar mais" never drops the focus: it stays `aria-disabled` while the page is read, so it keeps the focus, and
 * when the rows arrive the focus goes to the first control of the first new row, only if it was still on the button
 * (a person who moved to a filter keeps it there). A failed read leaves it on the button; a page with no new row
 * leaves it to the page's title hook.
 */
function useLoadMoreFocus(
  state: ExpenseListState,
  pageFocus: LoadMoreTitleFocus | undefined
) {
  const root = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const shownBefore = useRef(0);
  const wasLoading = useRef<boolean>(false);
  const { error, expenses, isLoadingMore } = state;
  const shown = expenses.length;
  useEffect(() => {
    if (isLoadingMore) {
      shownBefore.current = shown;
    } else if (wasLoading.current && error === null && held.current) {
      const row =
        root.current?.querySelectorAll("[data-expense-id]")[
          shownBefore.current
        ];
      const control = row?.querySelector<HTMLElement>("button");
      if (control !== null && control !== undefined) {
        held.current = false;
        control.focus();
      }
    }
    wasLoading.current = isLoadingMore;
  }, [error, isLoadingMore, shown]);
  const onFocus = useCallback(() => {
    held.current = true;
    pageFocus?.onFocus();
  }, [pageFocus]);
  const onBlur = useCallback(
    (event: FocusEvent<HTMLButtonElement>) => {
      const target = event.currentTarget;
      if (target.isConnected && !target.disabled) {
        held.current = false;
      }
      pageFocus?.onBlur(event);
    },
    [pageFocus]
  );
  return { onBlur, onFocus, root };
}

/** With a category on, "Limpar filtros" takes its pill out in one touch; the status is the segmented, which stays. */
function EmptyExpenses({
  filters,
  onClearFilters,
}: {
  filters: ExpenseFilters;
  onClearFilters: () => void;
}) {
  if (filters.categoryId === "") {
    return (
      <ListNoResult>
        {filters.status === "voided"
          ? "Nenhuma despesa anulada neste período."
          : "Nenhuma despesa neste período."}
      </ListNoResult>
    );
  }
  return (
    <>
      <ListNoResult>Nenhuma despesa encontrada com estes filtros.</ListNoResult>
      <Button onClick={onClearFilters} type="button" variant="outline">
        Limpar filtros
      </Button>
    </>
  );
}

const LIST_TITLE_ID = "expense-list-title";
const LIST_TITLE = "Despesas do período";

export function ExpenseList({
  busyKey,
  filters,
  onClearFilters,
  onEdit,
  onLoadMore,
  onRestore,
  onRetry,
  onVoid,
  loadMoreFocus,
  retryFocus,
  state,
}: ExpenseListProps) {
  const { expenses, isLoading } = state;
  const moreFocus = useLoadMoreFocus(state, loadMoreFocus);
  const handleLoadMore = useCallback(() => {
    if (!state.isLoadingMore) {
      onLoadMore();
    }
  }, [onLoadMore, state.isLoadingMore]);
  const narrow = useMediaQuery(NARROW_ROW_QUERY);
  const unknown = isLoading && expenses.length === 0;
  const loadError = state.error ? (
    <LoadError
      busy={isLoading || state.isLoadingMore}
      message={state.error}
      onBlur={retryFocus?.onBlur}
      onFocus={retryFocus?.onFocus}
      onRetry={onRetry}
    />
  ) : null;
  if (state.error !== null && expenses.length === 0 && !isLoading) {
    return loadError;
  }
  const showTotal = !isLoading || expenses.length > 0;
  const period = (
    <ListBlock.Header
      aria-live="polite"
      className="items-end justify-between"
      role="status"
    >
      <PeriodTotal filters={filters} state={state} />
    </ListBlock.Header>
  );
  const total = loadedTotal(state);
  const count = showTotal ? countLabel(state.count) : "";
  let block = (
    <ListBlock
      className={REGISTRY_LIST_WIDTH}
      count={count}
      id={LIST_TITLE_ID}
      state="rows"
      title={LIST_TITLE}
    >
      {period}
      {expenses.map((expense) => (
        <ExpenseRow
          busyKey={busyKey}
          expense={expense}
          key={expense.id}
          narrow={narrow}
          onEdit={onEdit}
          onRestore={onRestore}
          onVoid={onVoid}
        />
      ))}
      {state.nextCursor === null ? null : (
        <ListBlock.More>
          <Button
            aria-disabled={state.isLoadingMore || undefined}
            disabled={busyKey !== null}
            onBlur={moreFocus.onBlur}
            onClick={handleLoadMore}
            onFocus={moreFocus.onFocus}
            type="button"
            variant="ghost"
          >
            {state.isLoadingMore ? "Carregando…" : "Carregar mais"}
          </Button>
        </ListBlock.More>
      )}
      {total}
    </ListBlock>
  );
  if (unknown) {
    block = (
      <ListBlock
        className={REGISTRY_LIST_WIDTH}
        count={count}
        id={LIST_TITLE_ID}
        skeleton={<RowSkeleton mark="none" value />}
        state="loading"
        title={LIST_TITLE}
      >
        {period}
        {total}
      </ListBlock>
    );
  } else if (expenses.length === 0) {
    block = (
      <ListBlock
        className={REGISTRY_LIST_WIDTH}
        count={count}
        emptyNotice={
          <EmptyExpenses filters={filters} onClearFilters={onClearFilters} />
        }
        id={LIST_TITLE_ID}
        state="filtered-empty"
        title={LIST_TITLE}
      >
        {period}
        {total}
      </ListBlock>
    );
  }
  return (
    <div aria-busy={isLoading} className="grid gap-2" ref={moreFocus.root}>
      {loadError}
      {block}
    </div>
  );
}
