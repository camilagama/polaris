import ChevronRightIcon from "lucide-react/dist/esm/icons/chevron-right";
import UserRoundIcon from "lucide-react/dist/esm/icons/user-round";
import { Fragment, type ReactElement, type ReactNode } from "react";
import type { LoadMoreTitleFocus } from "@/lib/use-load-more-focus";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { ListBlock } from "@/ui/list-block";
import { Money } from "@/ui/money";
import { RowInitials } from "@/ui/row-tile";
import { RowSkeleton } from "@/ui/skeleton";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { isPlainClick } from "../lib/plain-click";
import type { HistoryRow } from "./sale-history-model";

/** `--border` is white at 6% in the dark and the outline badge nearly loses its edge: the control border keeps it. */
const OUTLINE_BADGE_EDGE = "border-input";

/**
 * The status of a sale, as the badges of the history and of the detail write it. With `commonStateAsText` (the list)
 * the ordinary state, confirmed, is not a badge: nearly every row is confirmed, so the same badge on all of them hides
 * the few that are not. It stays in the row's accessible name as text for the screen reader only, in the same place
 * the badge was.
 */
export function SaleStatusBadges({
  backdated = false,
  commonStateAsText = false,
  returnsBadge,
  statusLabel,
  statusTone,
}: {
  backdated?: boolean;
  commonStateAsText?: boolean;
  returnsBadge: string | null;
  statusLabel: string;
  statusTone: "cancelled" | "confirmed";
}) {
  const common = commonStateAsText && statusTone === "confirmed";
  return (
    <>
      {common ? (
        <span className="sr-only">{statusLabel}</span>
      ) : (
        <Badge
          className={
            statusTone === "cancelled" ? undefined : OUTLINE_BADGE_EDGE
          }
          variant={statusTone === "cancelled" ? "destructive" : "outline"}
        >
          {statusLabel}
        </Badge>
      )}
      {returnsBadge ? <Badge variant="warning">{returnsBadge}</Badge> : null}
      {backdated ? (
        <Badge className={OUTLINE_BADGE_EDGE} variant="outline">
          Retroativa
        </Badge>
      ) : null}
    </>
  );
}

/**
 * The row is the customer (the name is what the shop owner remembers, "Sem cliente" when there is none) with the
 * badges of the sale beside it, and under it one line of support: the date and the time, the method and what was sold
 * (the name of the first item and "e mais N itens"; only the count when the read has no name). The line wraps instead
 * of cutting, and each piece keeps the "·" that follows it, so a wrapped line never starts with the dot. The date and the time are one piece, joined by a comma and a no-break space, so it has no
 * break inside; only when the column cannot hold it (a total of 7 digits) the time drops whole to the next line, after the comma. Only the
 * end of a name wider than the line gets an ellipsis; the badges go under a name that leaves them no room. The name of
 * the item is the other text that gets an ellipsis, on one line, at any width; "e mais N itens" drops whole under it
 * when the name would be left with less than 8 rem. Narrower than 17.9 rem the row stops being one line of cells: the
 * data take the full width, nothing else is cut, and the value goes under them, beside the chevron. The width
 * is the row's own (`@container` on the `li`) and in `rem`, so a bigger browser font reaches it on a wider window. A
 * 320 px window at the default font is 18 rem of row and keeps the layout beside the value; at 20 px the same window
 * is about 14 rem and wraps. From 20.5 rem (360 px, default font) up the avatar column fits.
 */
const ROW =
  "flex items-center gap-2 px-2.5 py-2.5 md:gap-3 md:px-4 @max-[17.9rem]:flex-wrap";
const WRAPPED_DATA = "@max-[17.9rem]:basis-full @max-[17.9rem]:flex-none";
const WRAPPED_TEXT =
  "@max-[17.9rem]:[&_span:not([data-whole])]:overflow-visible @max-[17.9rem]:[&_span:not([data-whole])]:whitespace-normal @max-[17.9rem]:[&_span:not([data-whole])]:[overflow-wrap:anywhere]";
const WRAPPED_LINE = `@max-[17.9rem]:block @max-[17.9rem]:[&>span:not([data-items])]:inline ${WRAPPED_TEXT}`;

/** The pieces of the support line before what was sold, each with the dot that separates it from the next, so a wrap never starts with one. */
function supportPieces(row: HistoryRow): { text: string; whole: boolean }[] {
  return [
    { text: `${row.dateTimeText}\u00A0·`, whole: true },
    { text: `${row.methodText}\u00A0·`, whole: false },
  ];
}

/**
 * The last piece: the name of the first item, the one text that is cut, and how many others there are. `data-whole`
 * keeps the narrow row from wrapping the name; the basis of 8 rem, capped at the name's own width, is what sends the
 * count under a long name on a phone and leaves it beside the name where both fit.
 */
function SoldItems({ row }: { row: HistoryRow }) {
  if (row.itemName === null) {
    return (
      <span className="min-w-0 max-w-full tabular-nums">
        {row.itemCountText}
      </span>
    );
  }
  return (
    <span
      className="inline-flex min-w-0 max-w-full flex-wrap gap-x-1"
      data-items=""
    >
      <span
        className="min-w-0 max-w-max flex-[1_1_8rem] truncate"
        data-whole=""
      >
        {row.itemName}
      </span>{" "}
      {row.itemCountText === "" ? null : (
        <span className="tabular-nums" data-whole="">
          {row.itemCountText}
        </span>
      )}
    </span>
  );
}

const DATE_TIME_JUNCTION = ",\u00A0";

/** The no-break space keeps the date and the time together; the `<wbr>` after it is the one place the piece may break, and only when the column cannot hold it (a total of 7 digits), so the time drops whole and the date is never cut. */
function breakableAfterComma(text: string): ReactNode {
  const at = text.indexOf(DATE_TIME_JUNCTION);
  if (at < 0) {
    return text;
  }
  const cut = at + DATE_TIME_JUNCTION.length;
  return (
    <>
      {text.slice(0, cut)}
      <wbr />
      {text.slice(cut)}
    </>
  );
}

function RowBody({ chevron, row }: { chevron: boolean; row: HistoryRow }) {
  return (
    <>
      <RowInitials className="@max-[17.9rem]:hidden hidden size-8 md:size-9 min-[22.5rem]:grid">
        {row.customerInitials || (
          <UserRoundIcon aria-hidden="true" className="size-4" />
        )}
      </RowInitials>
      <div
        className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-0.5 overflow-hidden ${WRAPPED_DATA}`}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className={`flex min-w-0 max-w-full font-medium ${WRAPPED_LINE}`}>
            <span className="truncate">{row.customerText}</span>
          </p>
          <SaleStatusBadges
            backdated={row.backdated}
            commonStateAsText
            returnsBadge={row.returnsBadge}
            statusLabel={row.statusLabel}
            statusTone={row.statusTone}
          />
        </div>
        <p
          className={cn(
            "flex min-w-0 flex-wrap gap-x-1",
            SUPPORT_CLASS,
            WRAPPED_LINE
          )}
        >
          {supportPieces(row).map((piece) => (
            <Fragment key={piece.text}>
              <span
                className="min-w-0 max-w-full tabular-nums"
                data-whole={piece.whole ? "" : undefined}
              >
                {piece.whole ? breakableAfterComma(piece.text) : piece.text}
              </span>{" "}
            </Fragment>
          ))}
          <SoldItems row={row} />
        </p>
      </div>
      <Money
        className="@max-[17.9rem]:ml-auto shrink-0 font-semibold tracking-tight md:text-value-md"
        size="sm"
        text={row.totalText}
      />
      {chevron ? (
        <ChevronRightIcon
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
      ) : null}
    </>
  );
}

/** What the page needs to know of the focus on a link of the list, to take it to the title when the connection drops and the link goes. */
export type LinkFocus = LoadMoreTitleFocus;

/**
 * One sale. With a connection the whole row is the link to the detail (its touch area is the row, the focus ring
 * is drawn inside it because the card clips); without one there is no detail to open (it is read from the
 * server), so the row is plain text.
 */
function HistoryItem({
  linkFocus,
  offline,
  onOpen,
  row,
}: {
  linkFocus?: LinkFocus | undefined;
  offline: boolean;
  onOpen?: ((saleId: string) => void) | undefined;
  row: HistoryRow;
}) {
  return (
    <li className="@container" data-sale-id={row.id}>
      {offline ? (
        <div className={ROW}>
          <RowBody chevron={false} row={row} />
        </div>
      ) : (
        <a
          className={`${ROW} focus-ring hover:bg-muted/60 focus-visible:-outline-offset-3`}
          href={row.detailHref}
          onBlur={linkFocus?.onBlur}
          onClick={
            onOpen === undefined
              ? undefined
              : (event) => {
                  if (isPlainClick(event)) {
                    onOpen(row.id);
                  }
                }
          }
          onFocus={linkFocus?.onFocus}
        >
          <RowBody chevron row={row} />
        </a>
      )}
    </li>
  );
}

/** A line of the list is date, customer and value: past 48 rem the value drifts a screen away from the date. */
const HISTORY_LIST_WIDTH = "max-w-3xl";

type HistoryNoRows =
  | { state: "loading" }
  | { notice: ReactNode; state: "filtered-empty" };

/**
 * The frame of a history with no rows to draw: the skeleton while it loads, or the sentence of a list with no sales,
 * and the total always last. `total` is a `ListBlock.Total` element: the frame only takes it as the total when it is
 * one of its direct children.
 */
export function SaleHistoryNoRows({
  chevron = false,
  count,
  title = "Vendas",
  total,
  ...body
}: HistoryNoRows & {
  chevron?: boolean;
  count: string;
  title?: string;
  total: ReactElement;
}) {
  if (body.state === "loading") {
    return (
      <ListBlock
        className={HISTORY_LIST_WIDTH}
        count={count}
        skeleton={
          <RowSkeleton chevron={chevron} mark="circle-from-360" value />
        }
        state="loading"
        title={title}
      >
        {total}
      </ListBlock>
    );
  }
  return (
    <ListBlock
      className={HISTORY_LIST_WIDTH}
      count={count}
      emptyNotice={body.notice}
      state="filtered-empty"
      title={title}
    >
      {total}
    </ListBlock>
  );
}

/** Newest first, one line per sale in the frame of the history, and the total (a `ListBlock.Total`) as the last line. */
export function SaleHistoryList({
  count = "",
  footer,
  linkFocus,
  loadMore,
  offline,
  onOpen,
  rows,
  title = "Vendas",
}: {
  count?: string;
  footer?: ReactElement | undefined;
  linkFocus?: LinkFocus | undefined;
  /** The "Carregar mais" button: it goes in the frame, after the last row and before the total. */
  loadMore?: ReactElement | null | undefined;
  offline: boolean;
  onOpen?: ((saleId: string) => void) | undefined;
  rows: readonly HistoryRow[];
  title?: string;
}) {
  return (
    <ListBlock
      className={HISTORY_LIST_WIDTH}
      count={count}
      state="rows"
      title={title}
    >
      {rows.map((row) => (
        <HistoryItem
          key={row.id}
          linkFocus={linkFocus}
          offline={offline}
          onOpen={onOpen}
          row={row}
        />
      ))}
      {loadMore ? <ListBlock.More>{loadMore}</ListBlock.More> : null}
      {footer}
    </ListBlock>
  );
}
