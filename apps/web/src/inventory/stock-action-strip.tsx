import { type FocusEvent, type MouseEvent, useCallback } from "react";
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
  return (
    <>
      {first ? null : " · "}
      <TextLink
        inline
        className={
          link.text.length <= UNBROKEN_LINK_LENGTH
            ? "whitespace-nowrap"
            : undefined
        }
        href={link.href}
        onBlur={focus?.onBlur}
        onClick={handleClick}
        onFocus={focus?.onFocus}
      >
        {glueCountToNextWord(link.text)}
      </TextLink>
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
      {links.map((link, position) => (
        <AttentionLink
          first={position === 0}
          focus={focus?.[link.id]}
          key={link.id}
          link={link}
          onApply={onApply}
        />
      ))}
    </ActionStrip>
  );
}
