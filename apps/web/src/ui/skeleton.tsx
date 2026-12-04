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

/**
 * The ghost of one list row, with the heights of the real one (name 16 px, support line 14 px, mark 36 px), so a list
 * that loads does not jump when the data arrives. `mark` is the circle of the rows that have one.
 */
function RowSkeleton({ mark = true }: { mark?: boolean }) {
  return (
    <div className="flex items-center gap-3" data-slot="row-skeleton">
      {mark ? <Skeleton className="size-9 shrink-0 rounded-full" /> : null}
      <div className="grid min-w-0 flex-1 gap-1.5">
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="h-3.5 w-56 max-w-full" />
      </div>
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

export { RankingRowSkeleton, RowSkeleton, Skeleton, TotalSkeleton };
