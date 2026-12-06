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

export {
  LineSkeleton,
  RankingRowSkeleton,
  RowSkeleton,
  Skeleton,
  TotalSkeleton,
};
