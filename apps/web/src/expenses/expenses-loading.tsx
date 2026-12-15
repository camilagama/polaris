import { Skeleton } from "@/ui/skeleton";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";

/**
 * The Despesas screen while its chunk loads: the boxes of the screen the moment it mounts, with the list still being
 * read (the title line with its action, the parts, the filter bar, the card of the list), at the heights that screen
 * measures, so what comes takes the place of the skeleton without moving. The card is the last block: an empty month
 * shrinks it and more rows grow it, below, once the read ends.
 */
export function ExpensesLoading() {
  return (
    <div className="grid grid-cols-1 gap-4" role="status">
      <span className="sr-only">Carregando as despesas…</span>
      <div
        aria-hidden="true"
        className={`grid h-[4.75rem] content-between md:flex md:h-8 md:items-center md:justify-between ${REGISTRY_LIST_WIDTH}`}
      >
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-8 w-full md:w-36" />
      </div>
      <Skeleton
        aria-hidden="true"
        className="h-9 w-72 max-w-full rounded-lg md:h-8"
      />
      <Skeleton aria-hidden="true" className="h-11 w-full max-w-lg md:h-8" />
      <Skeleton
        aria-hidden="true"
        className="h-[18.4375rem] w-full rounded-xl md:h-[18.8125rem]"
      />
    </div>
  );
}
