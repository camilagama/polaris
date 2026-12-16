import type { Api } from "../api";
import { PROBLEM_TEXT } from "../api";
import { tableRow } from "../blocks";
import {
  type Dom,
  hasControlCharacter,
  labelName,
  storeNameInList,
} from "../dom";
import {
  billingStateText,
  brasiliaDay,
  planText,
  storeStatusText,
} from "../format";
import { createNotice } from "../notice";
import { MAX_QUERY_LENGTH } from "../search-limits";
import type { OrganizationPage, OrganizationSummary } from "../types";

const PAGE_SIZE = "25";
const SKELETON_ROWS = 5;

const HEADERS = [
  "Loja",
  "Situação",
  "Assinatura",
  "Plano em vigor",
  "Fim do acesso",
  "Ação",
] as const;

const EMPTY_WITH_QUERY =
  "Tente menos letras do nome ou deixe o campo vazio para ver todas as lojas.";
const EMPTY_WITHOUT_QUERY =
  "Este ambiente ainda não tem loja. Confira o ambiente no alto da página.";

function countText(count: number, more: boolean): string {
  if (count === 0) {
    return "Nenhuma loja encontrada.";
  }
  const found =
    count === 1 ? "1 loja encontrada." : `${count} lojas encontradas.`;
  return more ? `${found} Há mais: use Carregar mais.` : found;
}

/**
 * Lojas (AC-4): the search by exact ID or the start of the name, as the server does it. The text goes to the server
 * as it was typed (no wildcard is added, nothing is trimmed or rewritten); a text the server would refuse (too long,
 * a control character) is refused here with a sentence, and the request is not made.
 */
export function organizationsView(
  dom: Dom,
  api: Api,
  onSelect: (organization: OrganizationSummary) => void,
  /** The verb of each row's button: the v1's "Ver loja", or what the screen does with the store chosen. */
  action = "Ver loja",
  /** The Lojas screen asks for the first page when it opens; the screens that only pick a store wait for the search. */
  options: { loadOnOpen?: boolean } = {}
): HTMLElement {
  const notice = createNotice(dom);
  const input = dom.el("input", {
    "aria-describedby": "busca-dica",
    autocomplete: "off",
    id: "busca",
    maxlength: String(MAX_QUERY_LENGTH),
    name: "busca",
    spellcheck: "false",
    type: "search",
  });
  const searchButton = dom.el("button", { type: "submit" }, "Buscar");
  const moreButton = dom.el(
    "button",
    { class: "secondary", hidden: "", type: "button" },
    "Carregar mais"
  );
  const rows = dom.el("tbody");
  const nextStep = dom.el("p", { class: "hint", hidden: "" });
  // five lines where the table will be, only while there is nothing yet to keep on screen
  const skeleton = dom.el(
    "div",
    { "aria-hidden": "true", class: "skeleton", hidden: "" },
    ...Array.from({ length: SKELETON_ROWS }, () =>
      dom.el("span", { class: "skeleton-row" })
    )
  );
  const results = dom.el(
    "table",
    { class: "grid", hidden: "" },
    dom.el("caption", { class: "sr-only" }, "Lojas encontradas"),
    dom.el(
      "thead",
      {},
      dom.el(
        "tr",
        {},
        ...HEADERS.map((header) => dom.el("th", { scope: "col" }, header))
      )
    ),
    rows
  );

  const wrapper = dom.el("div", { class: "results" }, skeleton, results);

  let query = "";
  let next: string | null = null;
  let shown = 0;
  let loading = false;
  /** Only the latest read may paint: an answer that comes back after a newer read started is dropped. */
  let generation = 0;

  // `aria-disabled`, not `disabled`: the button keeps the keyboard focus while the server answers
  const busy = (on: boolean) => {
    loading = on;
    for (const button of [searchButton, moreButton]) {
      button.setAttribute("aria-disabled", String(on));
    }
  };

  /** Nothing of the search before stays: a failure must not leave the rows and the cursor of the one before. */
  const reset = () => {
    rows.replaceChildren();
    shown = 0;
    next = null;
    results.setAttribute("hidden", "");
    moreButton.setAttribute("hidden", "");
    nextStep.setAttribute("hidden", "");
  };

  const row = (organization: OrganizationSummary) => {
    const open = dom.el(
      "button",
      {
        "aria-label": `${action} ${labelName(organization.name)} (${organization.id})`,
        class: "secondary",
        type: "button",
      },
      action
    );
    open.addEventListener("click", () => onSelect(organization));
    return tableRow(dom, HEADERS, [
      storeNameInList(dom, organization.name, organization.id),
      storeStatusText(organization.status),
      billingStateText(organization.billingState),
      planText(organization.planInForce),
      brasiliaDay(organization.accessEndsAt),
      open,
    ]);
  };

  const problem = (text: string, automatic: boolean) => {
    if (automatic) {
      notice.readFailed(text);
    } else {
      notice.alert(text);
    }
  };

  const load = async (after: string | null, automatic = false) => {
    generation += 1;
    const mine = generation;
    const parameters = new URLSearchParams({ limit: PAGE_SIZE, query });
    if (after !== null) {
      parameters.set("after", after);
    }
    const fresh = after === null;
    // the read the screen makes on opening does not lock the search: what the operator types replaces it
    busy(!automatic);
    wrapper.setAttribute("aria-busy", "true");
    if (fresh) {
      if (shown === 0) {
        // nothing on screen to keep: the skeleton holds the place, so the table does not push the page when it comes
        nextStep.setAttribute("hidden", "");
        skeleton.removeAttribute("hidden");
      } else {
        // the table before stays, dimmer, until the answer replaces it
        wrapper.setAttribute("class", "results refreshing");
      }
    }
    notice.status("Buscando lojas…");
    const answer = await api.get<OrganizationPage>(
      `/api/organizations?${parameters.toString()}`
    );
    if (mine !== generation) {
      return;
    }
    busy(false);
    wrapper.removeAttribute("aria-busy");
    wrapper.setAttribute("class", "results");
    skeleton.setAttribute("hidden", "");
    if (fresh) {
      reset();
    }
    if (!answer.ok) {
      problem(PROBLEM_TEXT[answer.problem], automatic);
      return;
    }
    const added = answer.data.organizations.map(row);
    rows.append(...added);
    shown += answer.data.organizations.length;
    ({ next } = answer.data);
    if (shown === 0) {
      results.setAttribute("hidden", "");
      nextStep.textContent =
        query === "" ? EMPTY_WITHOUT_QUERY : EMPTY_WITH_QUERY;
      nextStep.removeAttribute("hidden");
    } else {
      results.removeAttribute("hidden");
    }
    if (next === null) {
      moreButton.setAttribute("hidden", "");
    } else {
      moreButton.removeAttribute("hidden");
    }
    notice.status(countText(shown, next !== null));
    // "Carregar mais" may have just been hidden under the focus: the focus goes on to the first store it brought
    if (after !== null) {
      added[0]?.querySelector("button")?.focus();
    }
  };

  const form = dom.el(
    "form",
    { class: "search", novalidate: "" },
    dom.el("label", { for: "busca" }, "Buscar loja"),
    dom.el("div", { class: "search-row" }, input, searchButton),
    dom.el(
      "p",
      { class: "hint", id: "busca-dica" },
      options.loadOnOpen === true
        ? "ID exato da loja ou começo do nome."
        : "ID exato da loja ou começo do nome. Vazio lista todas."
    )
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (loading) {
      return;
    }
    const typed = input.value;
    if (typed.length > MAX_QUERY_LENGTH) {
      notice.alert(`A busca aceita até ${MAX_QUERY_LENGTH} caracteres.`);
      return;
    }
    if (hasControlCharacter(typed)) {
      notice.alert("A busca não aceita caracteres de controle.");
      return;
    }
    query = typed;
    load(null);
  });
  moreButton.addEventListener("click", () => {
    if (!loading && next !== null) {
      load(next);
    }
  });

  if (options.loadOnOpen === true) {
    load(null, true);
  }

  return dom.el(
    "section",
    { "aria-labelledby": "lojas-titulo", class: "area" },
    dom.el("h2", { id: "lojas-titulo" }, "Lojas"),
    form,
    notice.element,
    nextStep,
    wrapper,
    moreButton
  );
}
