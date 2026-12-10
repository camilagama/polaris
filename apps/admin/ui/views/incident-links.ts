import type { Dom } from "../dom";
import { isUuid } from "../uuid";

/** The path of an incident's screen, or null when the server's ID is not a UUID (no link is made from it). */
function incidentPath(id: unknown): string | null {
  return isUuid(id) ? `/incidentes/${id.toLowerCase()}` : null;
}

export function incidentLink(
  dom: Dom,
  item: { id: string },
  label: string
): HTMLAnchorElement | null {
  const path = incidentPath(item.id);
  return path === null
    ? null
    : dom.el("a", { "aria-label": label, href: path }, "Ver falha de envio");
}
