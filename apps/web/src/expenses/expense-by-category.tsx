import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { Block } from "@/ui/block";
import { Figure } from "@/ui/figure";
import { Money } from "@/ui/money";
import { ShareRowSkeleton } from "@/ui/skeleton";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { formatBrlAmount } from "../lib/format";
import { useMotionLevel } from "../lib/motion-level";
import { type CategoryShareRow, categoryShareRows } from "./expense-model";
import type { ExpenseFilters, ExpenseListState } from "./use-expense-list";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";

const TITLE_ID = "expense-by-category-title";

/**
 * How many lines the last split of each store had, for the skeleton of the next read. A store that never showed the
 * block has no entry and no skeleton: a month with no expense (or a server that sends no split) would take it away
 * again and move the list.
 */
const seenLines = new Map<string, number>();

export function showsCategoryBlock(filters: ExpenseFilters): boolean {
  return filters.categoryId === "" && filters.status === "active";
}

/**
 * The bar of a line: a drawing only (the name, the share and the amount are written beside it), in the one color of
 * the expenses in the bar of parts of the Resultado. On a desktop it grows from the left once when the lines are drawn;
 * on a phone and under reduced motion it is whole at once.
 */
function ShareBar({ width }: { width: number }) {
  const level = useMotionLevel();
  const [grown, setGrown] = useState(level !== "full");
  useEffect(() => {
    if (grown) {
      return;
    }
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setGrown(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [grown]);
  return (
    <div
      aria-hidden="true"
      className="h-2 w-full overflow-hidden rounded-full bg-muted"
      data-share-track=""
    >
      <div
        className="h-full origin-left rounded-full bg-(--chart-2) motion-full:transition-transform motion-full:duration-(--duration-panel) motion-full:ease-(--ease-soft)"
        data-share-bar=""
        style={{ transform: `scaleX(${grown ? 1 : 0})`, width: `${width}%` }}
      />
    </div>
  );
}

interface ShareLineProps {
  onPick: (categoryId: string) => void;
  row: CategoryShareRow;
}

/**
 * `-mx-1 px-1` with the width widened by the same 8 px: the text and the bar start where the title of the card starts
 * and end at its useful edge, and the hover background and the focus ring keep 4 px around the text.
 */
const LINE_CLASS =
  "-mx-1 grid w-[calc(100%+0.5rem)] gap-1.5 rounded-md px-1 py-2 text-left";

function ShareLineBody({
  action,
  row,
}: {
  /** The words only a screen reader hears before the name ("Filtrar por "), so the name of the button says what it does and still holds the text on screen. */
  action?: string;
  row: CategoryShareRow;
}) {
  return (
    <>
      <span className="flex @min-[20rem]:flex-row flex-col @min-[20rem]:items-baseline @min-[20rem]:justify-between @min-[20rem]:gap-x-3 gap-y-0.5">
        <span className={cn("min-w-0 @min-[20rem]:flex-1", NAME_CLASS)}>
          {action ? <span className="sr-only">{action}</span> : null}
          {row.name}
        </span>
        <span className="@min-[20rem]:ml-auto flex shrink-0 items-baseline gap-2 @min-[20rem]:self-auto self-end">
          <span className={SUPPORT_CLASS}>
            <Figure>{row.percent}%</Figure>
          </span>
          <Money size="sm" text={formatBrlAmount(row.amount)} />
        </span>
      </span>
      <ShareBar width={row.width} />
    </>
  );
}

function ShareLine({ onPick, row }: ShareLineProps) {
  const { categoryId } = row;
  const handleClick = useCallback(() => {
    if (categoryId !== null) {
      onPick(categoryId);
    }
  }, [categoryId, onPick]);
  if (categoryId === null) {
    return (
      <li>
        <div className={cn(LINE_CLASS, "min-h-11")} data-share-line="">
          <ShareLineBody row={row} />
        </div>
      </li>
    );
  }
  return (
    <li>
      <button
        className={cn(
          LINE_CLASS,
          "focus-ring min-h-11 motion-full:transition-colors hover:bg-accent active:bg-accent"
        )}
        data-share-line=""
        onClick={handleClick}
        type="button"
      >
        <ShareLineBody action="Filtrar por " row={row} />
      </button>
    </li>
  );
}

/** As many lines as the last split had, each as tall as a line of the split, so the list does not move. */
function ShareSkeleton({ lines }: { lines: number }) {
  return (
    <div
      aria-hidden="true"
      className="@container grid gap-1"
      data-share-skeleton=""
    >
      {Array.from({ length: lines }, (_, index) => (
        <ShareRowSkeleton key={index} />
      ))}
    </div>
  );
}

interface ExpenseByCategoryProps {
  categories: readonly ExpenseCategoryReadModel[];
  /** The names come from the categories read: until it ends the lines could not be written, so the skeleton stays. */
  categoriesLoading: boolean;
  filters: ExpenseFilters;
  organizationId: string;
  /** Applies the category to the filter bar of the list: the same filter the bar's own menu sets. */
  onPick: (categoryId: string) => void;
  state: ExpenseListState;
}

/**
 * "Por categoria": where the month's expenses went, the five largest categories and the rest in "Outras (N)", from
 * the same read as the list (the sum of the lines is the "Total do período"). Once it has been on the screen it holds
 * its height as lines of skeleton while the next read is open, and it leaves out of the page when there is nothing to split: a category chosen, the voided
 * ones, fewer than two categories, or an answer with no split.
 */
export function ExpenseByCategory({
  categories,
  categoriesLoading,
  filters,
  onPick,
  organizationId,
  state,
}: ExpenseByCategoryProps) {
  const rows = useMemo(
    () => categoryShareRows(state.totalsByCategory, categories, state.total),
    [categories, state.total, state.totalsByCategory]
  );
  if (rows) {
    seenLines.set(organizationId, rows.length);
  }
  if (!showsCategoryBlock(filters) || state.error !== null) {
    return null;
  }
  const skeletonLines = seenLines.get(organizationId);
  const reading =
    skeletonLines !== undefined &&
    (state.isLoading || categoriesLoading) &&
    rows === null;
  if (!(reading || rows)) {
    return null;
  }
  return (
    <Block
      className={REGISTRY_LIST_WIDTH}
      headingId={TITLE_ID}
      title="Por categoria"
      variant="plain"
    >
      {rows ? (
        <ul className="@container grid gap-1">
          {rows.map((row) => (
            <ShareLine key={row.key} onPick={onPick} row={row} />
          ))}
        </ul>
      ) : (
        <ShareSkeleton lines={skeletonLines ?? 0} />
      )}
    </Block>
  );
}
