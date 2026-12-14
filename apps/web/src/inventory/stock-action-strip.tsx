import { type MouseEvent, useCallback } from "react";
import { ActionStrip } from "@/ui/action-strip";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import type { StockAttentionLink } from "./stock-list-model";
import { TextLink } from "@/ui/text-link";
import { SUPPORT_CLASS } from "@/ui/title-class";

function AttentionLink({
  first,
  link,
  onApply,
}: {
  first: boolean;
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
      <TextLink inline href={link.href} onClick={handleClick}>
        {link.text}
      </TextLink>
    </>
  );
}

export function StockActionStrip({
  links,
  listFailed = false,
  onApply,
  unavailable,
}: {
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
          key={link.id}
          link={link}
          onApply={onApply}
        />
      ))}
    </ActionStrip>
  );
}
