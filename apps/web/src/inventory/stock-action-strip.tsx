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
        className="whitespace-nowrap"
        inline
        href={link.href}
        onBlur={focus?.onBlur}
        onClick={handleClick}
        onFocus={focus?.onFocus}
      >
        {link.text}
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
