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
 * CSS cannot tell where a line broke, so a "·" that opens one is pulled out to the left and covered. A cover and not a
 * clip, which would cut the focus ring of the link that opens a line. The room is the advance of "·" and the space
 * after it in Geist, which the browser may round by a pixel on a wrapped line.
 */
const PULLED_LINE =
  "relative -ml-(--dot-room) block [--dot-room:0.45em] before:absolute before:inset-y-0 before:-left-0.5 before:w-[calc(var(--dot-room)+0.125rem)] before:bg-card";
const EMPTY_DOT_ROOM = "ml-(--dot-room) max-w-[calc(100%-var(--dot-room))]";
const LEADING_LINK: StockAttentionLink["id"] = "without-stock";
const CAPPED_COUNT = " ou mais ";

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

/** A link keeps the same tree shape in any position and count: changing it would remount the link and drop its focus. */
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
  // Only a capped count makes a link long enough to wrap in a width the app supports
  const capped = link.text.includes(CAPPED_COUNT);
  const boxed = capped && link.id !== LEADING_LINK;
  const anchor = (
    <TextLink
      inline
      className={cn(
        "relative",
        unbroken && "whitespace-nowrap",
        // A first link that wraps is a box of its own: as inline text its next lines would start under the cover
        first && !boxed && [EMPTY_DOT_ROOM, capped && "inline-block"]
      )}
      href={link.href}
      onBlur={focus?.onBlur}
      onClick={handleClick}
      onFocus={focus?.onFocus}
    >
      {glueCountToNextWord(link.text)}
    </TextLink>
  );
  // Never boxed: a direct child of the line, beside the "·" of the link after it, as the touch target rule expects
  if (link.id === LEADING_LINK) {
    return anchor;
  }
  // Without a box the wrapper is `contents`, plain running text; the "·" goes inside it so the link keeps text beside it
  const dot = boxed ? "·\u00a0" : " ·\u00a0";
  return (
    <>
      {boxed && !first ? " " : null}
      <span
        className={
          boxed
            ? cn(
                "inline-block max-w-full",
                unbroken && "whitespace-nowrap",
                // The hanging indent starts the next lines of the link where its first one starts, out of the cover
                first ? EMPTY_DOT_ROOM : "pl-(--dot-room) -indent-(--dot-room)"
              )
            : "contents"
        }
      >
        {first ? null : dot}
        {anchor}
      </span>
    </>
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
