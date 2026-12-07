import type * as React from "react";
import { cn } from "@/lib/utils";

/* Polaris v5.1: a pulse of the muted color. Tailwind's `pulse` moves only the opacity and the base stops every animation under
   `prefers-reduced-motion`. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted", className)}
      data-slot="skeleton"
      {...props}
    />
  );
}

type RowSkeletonMark = "circle" | "circle-from-360" | "none";

const MARK_CLASS: Record<Exclude<RowSkeletonMark, "none">, string> = {
  circle: "size-9 shrink-0 rounded-full",
  "circle-from-360":
    "@max-[17.9rem]:hidden hidden size-8 shrink-0 rounded-full min-[22.5rem]:block md:size-9",
};

const GAP_CLASS: Record<RowSkeletonMark, string> = {
  circle: "gap-3",
  "circle-from-360": "gap-2 md:gap-3",
  none: "gap-3",
};

/**
 * The ghost of one list row, with the heights of the real one (name 16 px, support line 14 px, mark 36 px), so a list
 * that loads does not jump when the data arrives. `mark` is the circle of the rows that have one: "circle-from-360"
 * draws it only from 360 px, 32 px wide with an 8 px gap and 36 px with a 12 px gap from 760 px, and not at all in a
 * container narrower than 17.9 rem, as the history row does. The skeleton row is that container (a container query
 * needs one above the circle); it sits inside the list's side padding, so it measures that padding less than the
 * real `li`; "none" for a row with no mark.
 * `value` is the bar of the figure that closes the row on the right.
 */
function RowSkeleton({
  mark = "circle",
  value = false,
}: {
  mark?: RowSkeletonMark;
  value?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center",
        mark === "circle-from-360" && "@container",
        GAP_CLASS[mark]
      )}
      data-slot="row-skeleton"
    >
      {mark === "none" ? null : <Skeleton className={MARK_CLASS[mark]} />}
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-1.5">
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="h-3.5 w-56 max-w-full" />
      </div>
      {value ? <Skeleton className="h-4 w-16 shrink-0" /> : null}
    </div>
  );
}

type LineSkeletonWidth = "fixed" | "two-thirds";

const LINE_WIDTH_CLASS: Record<LineSkeletonWidth, string> = {
  fixed: "w-48",
  "two-thirds": "w-2/3",
};

/**
 * The ghost of one support line (`SUPPORT_CLASS`, 13 px over an 18 px line): a box 18 px tall, the line's own height, with
 * a bar of 14 px inside, so the line that replaces it does not move what is below. It stands for a line that may not exist
 * (the empty list of copies, the history of a target that never changed), the most common state. `width` is "fixed"
 * (12 rem) or "two-thirds" of the box; the box is `aria-hidden`, so the block names the wait once.
 */
function LineSkeleton({ width = "fixed" }: { width?: LineSkeletonWidth }) {
  return (
    <div
      aria-hidden="true"
      className="flex h-4.5 items-center"
      data-slot="line-skeleton"
    >
      <Skeleton className={cn("h-3.5", LINE_WIDTH_CLASS[width])} />
    </div>
  );
}

/**
 * The ghost of the lines of a note inside a card (the list of rules, of targets) while its read is open: three bars of
 * 14 px, two-thirds, half and a third of the width, 8 px apart, 58 px in all. The note that holds them keeps its own
 * minimum height, so the list or the empty text that replaces them does not move the screen. The box is `aria-hidden`:
 * the note says the wait once.
 */
function NoteLinesSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid gap-2"
      data-slot="note-lines-skeleton"
    >
      <Skeleton className="h-3.5 w-2/3" />
      <Skeleton className="h-3.5 w-1/2" />
      <Skeleton className="h-3.5 w-1/3" />
    </div>
  );
}

/**
 * The ghost of one line of a split by share (the name over the bar of its share): a box at least 44 px tall with 8 px
 * of padding above and below and 4 px at the sides, the name as a bar of 20 px, 6 px under it the bar of 8 px. The real
 * line has the same box and a name of one line; a name that wraps makes it taller and the list only grows downwards.
 * The list that holds the lines is `aria-hidden`, so the block names the wait once.
 */
function ShareRowSkeleton() {
  return (
    <div
      className="grid min-h-11 gap-1.5 px-1 py-2"
      data-slot="share-row-skeleton"
    >
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-2 w-full rounded-full" />
    </div>
  );
}

/**
 * The ghost of a highlighted line with its period under it (the best day, then the span it covers): two bars, the heights of the line and of the period.
 * `reserveTwoLines` keeps the box of a line that takes two lines under 22.5 rem, as the real one does.
 */
function TotalSkeleton({
  reserveTwoLines = false,
}: {
  reserveTwoLines?: boolean;
}) {
  return (
    <div className="grid gap-1.5" data-slot="total-skeleton">
      <div
        className={
          reserveTwoLines ? "min-h-12 min-[22.5rem]:min-h-6" : undefined
        }
      >
        <Skeleton className="h-6 w-56 max-w-full" />
      </div>
      <Skeleton className="h-4 w-24" />
    </div>
  );
}

/**
 * The ghost of one line of a ranking: the miniature, and beside it the name over the bar. Under 20.75 rem of the line's
 * own width the name takes two lines (as the real one wraps), so the miniature spans three rows instead of two.
 */
function RankingRowSkeleton() {
  return (
    <div
      className="@container grid min-w-0 flex-1 border-t first:border-t-0"
      data-slot="ranking-row-skeleton"
    >
      <div className="grid min-h-12 grid-cols-[2rem_minmax(0,1fr)] content-center items-center gap-x-2 gap-y-1 py-2">
        <Skeleton className="@min-[20.75rem]:row-span-2 row-span-3 size-8 rounded-md" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="@min-[20.75rem]:hidden h-5 w-1/2" />
        <Skeleton className="h-1.5 w-full" />
      </div>
    </div>
  );
}

/**
 * The ghost of one limit of the plan (the name, how much of it the store uses, and the meter), as the real row is laid
 * out: under 640 px the name and the figure share a line of 20 px and the meter, 4 px tall, sits 6 px under it (30 px
 * in all); from 640 px the three share one line of 20 px, the meter in the middle. The box and its bars are
 * `aria-hidden`: the block names the wait once.
 */
function MeterRowSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid grid-cols-[minmax(0,1fr)_minmax(0,auto)] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_7rem]"
      data-slot="meter-row-skeleton"
    >
      <Skeleton
        aria-hidden="true"
        className="h-5 w-28 max-w-full sm:col-start-1 sm:row-start-1"
      />
      <Skeleton
        aria-hidden="true"
        className="h-5 w-16 justify-self-end sm:col-start-3 sm:row-start-1"
      />
      <Skeleton
        aria-hidden="true"
        className="col-span-2 h-1 rounded-full sm:col-span-1 sm:col-start-2 sm:row-start-1"
      />
    </div>
  );
}

type TotalValueSkeletonSize = "summary" | "row";

const TOTAL_VALUE_CLASS: Record<
  TotalValueSkeletonSize,
  { bar: string; box: string }
> = {
  summary: { bar: "h-5 w-28", box: "h-6" },
  row: { bar: "h-4 w-full", box: "h-5" },
};

/**
 * The ghost of the figure of a total line, in the box of the line the real figure sits in so the line does not move when it
 * comes. "summary" is the figure of a summary above a plot: a 24 px box with a bar of 20 px, 112 px wide. "row" is the
 * figure of a row of a table of totals: a 20 px box with a bar of 16 px as wide as the cell. It is not `LineSkeleton` (a
 * support line of 18 px) nor `BlockValueSkeleton` (the 32 px figure of a block). The box is `aria-hidden`: the screen that
 * reads names the wait once.
 */
function TotalValueSkeleton({
  size = "row",
}: {
  size?: TotalValueSkeletonSize;
}) {
  const { bar, box } = TOTAL_VALUE_CLASS[size];
  return (
    <span
      aria-hidden="true"
      className={cn("flex items-center", box)}
      data-slot="total-value-skeleton"
    >
      <Skeleton className={bar} />
    </span>
  );
}

/**
 * The ghost of one image of a product in the list of its images: the miniature of 72 px with the 12 px of breath the
 * real row has around it (96 px in all), and beside it the bars of the name (20 px) and of the size line (14 px). While
 * the row is narrower than 21.125 rem the real row's name and its three buttons no longer share a line, and the row is
 * 104 px: the box keeps that until the line fits. The skeleton is that container (a container query needs one above the
 * box). It stands for the row of an image with no variant tied to it and with no "Capa" badge, the most common; a row
 * that says "Associada a N variantes" is 10 px taller, and the list only grows downwards, as the last part of the
 * panel. The box and its bars are `aria-hidden`: the panel names the wait once.
 */
function ImageRowSkeleton() {
  return (
    <div className="@container" data-slot="image-row-skeleton">
      <div
        aria-hidden="true"
        className="grid @min-[21.125rem]:min-h-0 min-h-26 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3 p-3"
      >
        <Skeleton aria-hidden="true" className="size-18" />
        <div className="grid min-w-0 gap-1.5">
          <Skeleton aria-hidden="true" className="h-5 w-32 max-w-full" />
          <Skeleton aria-hidden="true" className="h-3.5 w-48 max-w-full" />
        </div>
      </div>
    </div>
  );
}

/**
 * The ghost of the pair a legend item ends with, the value and the share (two bars of 16 px, 64 and 32 px wide), for
 * the item whose dot and name are real. It stands in the item's own line, so the item wraps as the real one does;
 * the bars are `aria-hidden`, the list that holds the item names the wait once.
 */
function LegendFiguresSkeleton() {
  return (
    <>
      <Skeleton aria-hidden="true" className="h-4 w-16" />
      <Skeleton aria-hidden="true" className="h-4 w-8" />
    </>
  );
}

export {
  ImageRowSkeleton,
  LegendFiguresSkeleton,
  LineSkeleton,
  MeterRowSkeleton,
  NoteLinesSkeleton,
  RankingRowSkeleton,
  RowSkeleton,
  ShareRowSkeleton,
  Skeleton,
  TotalSkeleton,
  TotalValueSkeleton,
};
