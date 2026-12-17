import { PROBLEM_TEXT, type Problem } from "../api";
import type { ScreenTools } from "../app";
import { tableRow } from "../blocks";
import { focusAdded } from "../focus-added";
import { brasiliaDay } from "../format";
import { createNotice } from "../notice";
import { HOLD_STOPS_PURGE, REVIEW_DUE } from "../purge-words";
import type { LegalHoldPage, LegalHoldSummary } from "../types";
import { storePath } from "./case-links";

const PAGE_SIZE = "25";
export const NO_HOLDS = "Nenhuma loja com trava legal.";
const HOLDS_READ_ONLY =
  "Só leitura. Pôr, mudar a data de revisão e liberar a trava são ações de um atendimento de privacidade aberto da loja, na aba Apagamento e trava legal.";

const NOT_SOLVED_BY_READING: ReadonlySet<Problem> = new Set<Problem>([
  "forbidden",
  "session",
]);

const STORE_LINK_TEXT = "Ver loja";
const STORE_CELL_TEXT = "Loja da trava";

const HEADERS = ["Loja", "Desde", "Revisão em", "Situação"] as const;

function countText(count: number, more: boolean): string {
  const found = count === 1 ? "1 trava legal." : `${count} travas legais.`;
  return more ? `${found} Há mais: use Carregar mais.` : found;
}

function dueText(due: number): string {
  return due === 1
    ? `1 trava está ${REVIEW_DUE}: ela continua valendo até ser liberada.`
    : `${due} travas estão pendentes de revisão: elas continuam valendo até serem liberadas.`;
}

/**
 * Lojas com trava legal (`/retencoes`, corte admin-v2, Parte 7, AC-P7.4): the holds in force, read only, as the server
 * lists them. It names the store by its ID only, which rides in the tooltip and is not a text of the row. A hold past
 * its review date is marked "pendente de revisão" and is still in force. Nothing here places or releases a hold: that is an act of a case.
 */
export function legalHoldsView(tools: ScreenTools): HTMLElement {
  const { api, can, dom } = tools;
  const notice = createNotice(dom);
  const due = dom.el("p", { class: "warning", hidden: "" });
  const moreButton = dom.el(
    "button",
    { class: "secondary", hidden: "", type: "button" },
    "Carregar mais"
  );
  const rereadButton = dom.el(
    "button",
    {
      "aria-disabled": "false",
      class: "secondary",
      hidden: "",
      type: "button",
    },
    "Reler as travas"
  );
  const rows = dom.el("tbody");
  const nextStep = dom.el(
    "p",
    { class: "hint", hidden: "" },
    ...(can("privacy_case:manage")
      ? [
          "Para pôr uma trava, abra o pedido de dados da loja e use a aba Apagamento e trava legal. ",
          dom.el("a", { href: "/privacidade" }, "Ir para Pedidos de dados"),
        ]
      : [
          "Quem atende os pedidos de dados da loja põe a trava, na aba Apagamento e trava legal.",
        ])
  );
  const list = dom.el(
    "table",
    { class: "grid", hidden: "" },
    dom.el("caption", { class: "sr-only" }, "Travas legais vigentes"),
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

  let next: string | null = null;
  let shown = 0;
  let loading = false;
  let rereadAttached = false;

  const storeCell = (hold: LegalHoldSummary) => {
    const path = storePath(hold.organizationId);
    return can("organization:diagnose") && path !== null
      ? dom.el(
          "span",
          { title: hold.organizationId },
          dom.el(
            "a",
            {
              "aria-label": `${STORE_LINK_TEXT} da trava desde ${brasiliaDay(hold.placedAt)}, revisão em ${brasiliaDay(hold.reviewAt)}, código final ${hold.organizationId.slice(-4)}`,
              href: path,
            },
            STORE_LINK_TEXT
          ),
          dom.el(
            "span",
            { "aria-hidden": "true", class: "hint" },
            ` · final ${hold.organizationId.slice(-4)}`
          )
        )
      : dom.el(
          "span",
          { title: hold.organizationId },
          STORE_CELL_TEXT,
          dom.el(
            "span",
            { class: "hint" },
            ` · final ${hold.organizationId.slice(-4)}`
          )
        );
  };

  const row = (hold: LegalHoldSummary) =>
    tableRow(dom, HEADERS, [
      storeCell(hold),
      brasiliaDay(hold.placedAt),
      brasiliaDay(hold.reviewAt),
      hold.reviewDue ? `Vigente · ${REVIEW_DUE}` : "Vigente",
    ]);

  const setLoading = (value: boolean) => {
    loading = value;
    const flag = value ? "true" : "false";
    moreButton.setAttribute("aria-disabled", flag);
    rereadButton.setAttribute("aria-disabled", flag);
  };

  const showPage = (data: LegalHoldPage) => {
    const added = data.holds.map(row);
    rows.append(...added);
    shown += added.length;
    next = typeof data.next === "string" ? data.next : null;
    if (typeof data.dueForReview === "number" && data.dueForReview > 0) {
      due.textContent = dueText(data.dueForReview);
      due.removeAttribute("hidden");
    }
    if (shown > 0) {
      list.removeAttribute("hidden");
    } else {
      nextStep.removeAttribute("hidden");
    }
    if (next === null) {
      moreButton.setAttribute("hidden", "");
    } else {
      moreButton.removeAttribute("hidden");
    }
    return added;
  };

  const pageOrProblem = (
    answer:
      | { data: Partial<LegalHoldPage> | null | undefined; ok: true }
      | { ok: false; problem: Problem }
  ): LegalHoldPage | Problem => {
    if (!answer.ok) {
      return answer.problem;
    }
    return Array.isArray(answer.data?.holds)
      ? (answer.data as LegalHoldPage)
      : "failed";
  };

  const countSaid = (
    after: string | null,
    automatic: boolean,
    added: HTMLElement[]
  ) => {
    const text = shown === 0 ? NO_HOLDS : countText(shown, next !== null);
    if (after !== null) {
      focusAdded({ added, moreButton, notice, text });
    } else if (automatic) {
      notice.status(text);
    } else {
      notice.success(text);
    }
  };

  const load = async (after: string | null, automatic = false) => {
    const query = after === null ? "" : `&after=${encodeURIComponent(after)}`;
    setLoading(true);
    notice.status("Buscando travas legais…");
    const answer = await api.get<LegalHoldPage>(
      `/api/legal-holds?limit=${PAGE_SIZE}${query}`
    );
    setLoading(false);
    const page = pageOrProblem(answer);
    if (typeof page === "string") {
      if (after === null) {
        if (NOT_SOLVED_BY_READING.has(page)) {
          rereadButton.setAttribute("hidden", "");
        } else {
          if (!rereadAttached) {
            rereadAttached = true;
            section.append(rereadButton);
          }
          rereadButton.removeAttribute("hidden");
        }
      }
      (automatic ? notice.readFailed : notice.alert)(PROBLEM_TEXT[page]);
      return;
    }
    rereadButton.setAttribute("hidden", "");
    countSaid(after, automatic, showPage(page));
  };

  moreButton.addEventListener("click", () => {
    if (!loading && next !== null) {
      load(next);
    }
  });

  rereadButton.addEventListener("click", () => {
    if (!loading) {
      load(null);
    }
  });

  const section = dom.el(
    "section",
    { "aria-labelledby": "retencoes-titulo", class: "area" },
    dom.el("h2", { id: "retencoes-titulo" }, "Travas legais vigentes"),
    dom.el("p", { class: "hint" }, HOLDS_READ_ONLY),
    dom.el("p", { class: "hint" }, HOLD_STOPS_PURGE),
    due,
    notice.element,
    nextStep,
    dom.el("div", { class: "results" }, list),
    moreButton
  );
  load(null, true);
  return section;
}
