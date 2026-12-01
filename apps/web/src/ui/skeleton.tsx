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

export { RowSkeleton, Skeleton };
