import ArrowRightIcon from "lucide-react/dist/esm/icons/arrow-right";
import {
  type FocusEvent,
  type ReactNode,
  type RefObject,
  useCallback,
} from "react";
import { cn } from "@/lib/utils";
import { salesCountText } from "../home/home-model";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";

export interface SalesCoverFocus {
  onBlur: (event: FocusEvent<HTMLElement>) => void;
  onFocus: () => void;
}

interface SalesWay {
  onOpen: () => void;
  /** The dates of the sales, as the name of the button says them: "de 01/10 a 14/10", "de hoje". */
  when: string;
}

/**
 * The way from a sales card to the Histórico: the whole card is the target. The button is an arrow at the end of the
 * title row, and its `::after` covers the tile (the button stays static, so the cover is measured against the tile);
 * the (i) and the keyboard control of the sparkline stay above it (`z-10`), as the title of the Resultado card of the
 * Início does. Its name says what it opens and the dates. The count on the support line is text, so the line stays one
 * line.
 */
function SalesCover({
  count,
  focus,
  pairs,
  way,
}: {
  count: number;
  focus: SalesCoverFocus;
  pairs: boolean;
  way: SalesWay;
}) {
  const label = count === 1 ? "Ver a venda" : `Ver as ${salesCountText(count)}`;
  return (
    <button
      aria-label={`${label} ${way.when} no Histórico`}
      className={cn(
        "focus-ring -my-3.25 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground after:absolute after:inset-0 after:rounded-xl hover:text-foreground focus-visible:-outline-offset-2",
        // in a column of 150 px the (i) is next to the arrow: 4 px into the padding of the tile keep their touch areas
        // apart without taking width from the name
        pairs && "min-[22.5rem]:max-md:-mr-1 min-[22.5rem]:max-md:ml-1"
      )}
      data-kpi-sales-link=""
      onBlur={focus.onBlur}
      onClick={way.onOpen}
      onFocus={focus.onFocus}
      type="button"
    >
      <ArrowRightIcon aria-hidden="true" className="size-4" />
    </button>
  );
}

/**
 * The cover of a sales card, with the focus it leaves behind going to the title: the hook follows the cover itself, not
 * only the connection. `outer` follows the same focus for who watches the whole card leave the page.
 */
export function useSalesCover({
  count,
  outer,
  pairs = false,
  title,
  way,
}: {
  count: number;
  outer?: SalesCoverFocus | undefined;
  /** The tile is one of two columns on a phone, as `pairs` of the `KpiTile`. */
  pairs?: boolean;
  title: RefObject<HTMLHeadingElement | null> | undefined;
  /** null: no cover. */
  way: SalesWay | null;
}): ReactNode {
  const own = useFocusTitleWhenGone<HTMLHeadingElement>(way !== null, title);
  const onBlur = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      own.onBlur(event);
      outer?.onBlur(event);
    },
    [outer, own.onBlur]
  );
  const onFocus = useCallback(() => {
    own.onFocus();
    outer?.onFocus();
  }, [outer, own.onFocus]);
  return way ? (
    <SalesCover
      count={count}
      focus={{ onBlur, onFocus }}
      pairs={pairs}
      way={way}
    />
  ) : null;
}
