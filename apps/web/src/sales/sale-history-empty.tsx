import ShoppingBagIcon from "lucide-react/dist/esm/icons/shopping-bag";
import { Button } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { LinkButton } from "@/ui/link-button";
import { ListNoResult } from "@/ui/list-notice";
import type { HistoryView } from "./sale-history-model";

type EmptyView = Extract<HistoryView, { kind: "empty" }>;

/**
 * The sentence of a history whose filters left no sale, for the notice of the frame. "Limpar filtros" is the way out:
 * the sentence alone made the person find the pills and take them out one by one.
 */
export function HistoryEmptyCard({
  onClearFilters,
  view,
}: {
  onClearFilters: () => void;
  view: EmptyView;
}) {
  return (
    <>
      <ListNoResult>{view.message}</ListNoResult>
      {view.clearFilters ? (
        <Button onClick={onClearFilters} type="button" variant="outline">
          Limpar filtros
        </Button>
      ) : null}
    </>
  );
}

/** A store with no sale and no filter on: only the empty state, with no frame and no total (zero over nothing says nothing). */
export function HistoryNothingYet({ view }: { view: EmptyView }) {
  return (
    <EmptyState
      afterRead
      icon={ShoppingBagIcon}
      title={view.message}
      {...(view.support === null ? {} : { support: view.support })}
    >
      {view.href ? (
        <LinkButton href={view.href}>Registrar uma venda</LinkButton>
      ) : null}
    </EmptyState>
  );
}
