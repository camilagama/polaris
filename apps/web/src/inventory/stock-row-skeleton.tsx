import {
  ButtonStripSkeleton,
  LabeledValueSkeleton,
  NameSupportSkeleton,
  ThumbnailSkeleton,
} from "@/ui/skeleton";

/** The layout of one row of the stock list, the same for the row and for its ghost. */
export const STOCK_ROW_CLASS = {
  grid: "grid gap-2 md:@3xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_18.5rem] md:@3xl:items-center md:@3xl:gap-6",
  lead: "min-w-0",
  leadWithPhoto: "flex min-w-0 items-center gap-3",
  // the 40 px box lends 1 px to the row padding on each side and takes 38 px, what a one-line name (20 px) and the
  // variant or SKU line (18 px) add up to; beside a name alone, the box sets the height
  photo: "-my-px grid shrink-0",
  row: "@container grid items-stretch gap-3",
  values:
    "grid @max-[15.999rem]:grid-cols-1 grid-cols-2 gap-x-3 gap-y-2 text-support",
} as const;

/**
 * The ghost of one stock row with a one-line name, a support line and a known balance and cost: as tall as it, so the
 * list does not grow when it arrives. It is its own container, as wide as the content of the row.
 */
export function StockRowSkeleton({ thumbs }: { thumbs: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="@container"
      data-slot="stock-row-skeleton"
    >
      <div className={STOCK_ROW_CLASS.grid}>
        <div
          className={
            thumbs ? STOCK_ROW_CLASS.leadWithPhoto : STOCK_ROW_CLASS.lead
          }
        >
          {thumbs ? (
            <span className={STOCK_ROW_CLASS.photo}>
              <ThumbnailSkeleton />
            </span>
          ) : null}
          <NameSupportSkeleton />
        </div>
        <div className={STOCK_ROW_CLASS.values}>
          <LabeledValueSkeleton value="figure" />
          <LabeledValueSkeleton />
        </div>
        <ButtonStripSkeleton />
      </div>
    </div>
  );
}
