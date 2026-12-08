import type { Dom } from "../dom";
import { brasiliaMomentText } from "../format";
import { isUuid } from "../uuid";

/** The path of a case's screen, or null when the server's ID is not a UUID (no link is made from it). */
export function casePath(id: unknown): string | null {
  return isUuid(id) ? `/casos/${id.toLowerCase()}` : null;
}

export function storePath(id: unknown): string | null {
  return isUuid(id) ? `/lojas/${id.toLowerCase()}` : null;
}

/** The link to a case, named by when it was opened (a reason is not unique and may be long). */
export function caseLink(
  dom: Dom,
  item: { id: string; openedAt: string }
): HTMLAnchorElement | null {
  const path = casePath(item.id);
  return path === null
    ? null
    : dom.el(
        "a",
        {
          "aria-label": `Ver atendimento aberto em ${brasiliaMomentText(item.openedAt)}`,
          href: path,
        },
        "Ver atendimento"
      );
}

/** The link to the closed cases of a store, or null when the ID is not a UUID. */
export function closedCasesLink(dom: Dom, store: string): HTMLElement | null {
  return isUuid(store)
    ? dom.el(
        "p",
        {},
        dom.el(
          "a",
          { href: `/casos?estado=fechados&loja=${store.toLowerCase()}` },
          "Ver os atendimentos fechados desta loja"
        )
      )
    : null;
}

/** The link that opens a case, with the store chosen when there is one. */
export function newCaseLink(dom: Dom, store: string | null): HTMLElement {
  const path = isUuid(store)
    ? `/casos/novo?loja=${store.toLowerCase()}`
    : "/casos/novo";
  return dom.el(
    "p",
    { class: "action-link" },
    dom.el(
      "a",
      { class: "button-link", href: path },
      "Abrir atendimento de suporte"
    )
  );
}

/** A plain link, not a button, to open a case of the store: where a screen only points at the way. */
export function openCaseLink(dom: Dom, store: string): HTMLElement {
  const path = isUuid(store)
    ? `/casos/novo?loja=${store.toLowerCase()}`
    : "/casos/novo";
  return dom.el("a", { href: path }, "Abrir atendimento desta loja");
}
