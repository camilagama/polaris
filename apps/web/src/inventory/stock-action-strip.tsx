import { type FocusEvent, type MouseEvent, useCallback } from "react";
import { cn } from "@/lib/utils";
import { ActionStrip } from "@/ui/action-strip";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import type { StockAttentionLink } from "./stock-list-model";
import { TextLink } from "@/ui/text-link";
import { SUPPORT_CLASS } from "@/ui/title-class";

export interface AttentionLinkFocus {
  onBlur: (event: FocusEvent<HTMLElement>) => void;
  onFocus: () => void;
}

const COUNT_AND_NEXT_WORD = /^([\d.,]+(?: ou mais)? \S+)( .*)?$/;
const NO_BREAK_SPACE = "\u00a0";
/**
 * A link up to "100 ou mais sem custo" fits in one line of the card even at 320 px, so it does not break: split over two
 * lines, the box of an inline link covers the links beside it.
 */
const UNBROKEN_LINK_LENGTH = 21;

/*
 * CSS cannot tell where a line broke, so every link carries the room of a "·" before it and the whole line is pulled
 * left by that room: a "·" that opens a line lands in it, under a cover in the color of the card. A cover and not a
 * clip, which would cut the focus ring of the link that opens a line; the links are positioned so they paint above it.
 * The room is the advance of " · " in Geist; a written "·" takes the width of its own glyphs, which the browser may
 * round, so one line reads as plain text does.
 */
const PULLED_LINE =
  "relative -ml-(--dot-room) block [--dot-room:0.7em] before:absolute before:inset-y-0 before:left-0 before:w-(--dot-room) before:bg-card";
/** The room where no "·" is written, taken off the width the link may use. */
const EMPTY_DOT_ROOM = "ml-(--dot-room) max-w-[calc(100%-var(--dot-room))]";
/** The strip lists this one before the others, so no "·" ever comes before it. */
const LEADING_LINK: StockAttentionLink["id"] = "without-stock";

/**
 * The count sticks to the word after it ("3 com", "100 ou mais itens") with no-break spaces so it never ends a line
 * alone, and the rest of a long link breaks wherever it needs to: a nowrap on it would push it out of the card at 320 px. A wrapper element would also be a second node with the same text for `getByText`.
 */
function glueCountToNextWord(text: string) {
  const parts = COUNT_AND_NEXT_WORD.exec(text);
  if (parts === null) {
    return text;
  }
  const [, count = "", rest = ""] = parts;
  return count.replaceAll(" ", NO_BREAK_SPACE) + rest;
}

/**
 * Each link keeps one shape whatever comes before it, because a change of shape would remount it and drop its focus: the
 * leading one is bare, and each of the others is in a box with its "·", which is empty while the link comes first.
 */
function AttentionLink({
  first,
  focus,
  link,
  onApply,
}: {
  first: boolean;
  focus: AttentionLinkFocus | undefined;
  link: StockAttentionLink;
  onApply: (
    event: MouseEvent<HTMLAnchorElement>,
    link: StockAttentionLink
  ) => void;
}) {
  const handleClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => onApply(event, link),
    [link, onApply]
  );
  const unbroken = link.text.length <= UNBROKEN_LINK_LENGTH;
  const bare = link.id === LEADING_LINK;
  const anchor = (
    <TextLink
      inline
      className={cn(
        "relative",
        unbroken && "whitespace-nowrap",
        // A long bare link that wraps is a box of its own: as inline text its next lines would start under the cover
        bare && [EMPTY_DOT_ROOM, !unbroken && "inline-block"]
      )}
      href={link.href}
      onBlur={focus?.onBlur}
      onClick={handleClick}
      onFocus={focus?.onFocus}
    >
      {glueCountToNextWord(link.text)}
    </TextLink>
  );
  if (bare) {
    return anchor;
  }
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-baseline",
        first && EMPTY_DOT_ROOM
      )}
    >
      {first ? null : <span className="shrink-0 whitespace-pre"> · </span>}
      <span className="min-w-0">{anchor}</span>
    </span>
  );
}

export function StockActionStrip({
  focus,
  links,
  listFailed = false,
  onApply,
  unavailable,
}: {
  focus?: Record<StockAttentionLink["id"], AttentionLinkFocus>;
  links: StockAttentionLink[];
  /** The list failed to load: its alert is the one message, so the notice of the strip stays out. */
  listFailed?: boolean;
  unavailable: boolean;
  onApply: (
    event: MouseEvent<HTMLAnchorElement>,
    link: StockAttentionLink
  ) => void;
}) {
  if (listFailed) {
    return null;
  }
  if (unavailable) {
    return (
      <p className={SUPPORT_CLASS}>Avisos do estoque indisponíveis agora.</p>
    );
  }
  if (links.length === 0) {
    return null;
  }
  return (
    <ActionStrip
      className={`${REGISTRY_LIST_WIDTH} items-center [&_svg]:translate-y-0`}
    >
      <span className={PULLED_LINE}>
        {links.map((link, position) => (
          <AttentionLink
            first={position === 0}
            focus={focus?.[link.id]}
            key={link.id}
            link={link}
            onApply={onApply}
          />
        ))}
      </span>
    </ActionStrip>
  );
}
