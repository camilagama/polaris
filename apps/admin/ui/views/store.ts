import { NOT_FIXED_BY_READING, PROBLEM_TEXT } from "../api";
import type { ScreenTools } from "../app";
import { labelName, storeName } from "../dom";
import { brasiliaMomentText } from "../format";
import { createNotice } from "../notice";
import type { SupportCasePage } from "../types";
import { caseLink, closedCasesLink, newCaseLink } from "./case-links";
import { diagnosticsView } from "./diagnostics";
import { refundWindowView } from "./refund-window";

/** The most open cases of one store the box asks for; the server's page holds at most 50. */
const CASES_PAGE = "50";
const REASON_SHOWN = 80;

const OPEN_TO_SUSPEND = "Para suspender ou reativar, abra um atendimento.";
const OPEN_TO_CLASSIFY =
  "Para marcar a loja como interna, abra um atendimento.";
const OPEN_TO_SUSPEND_OR_CLASSIFY =
  "Para suspender, reativar ou marcar a loja como interna, abra um atendimento.";

/**
 * The one line that says where the store's actions are, with the button that opens the case beside it; an operator who
 * cannot suspend nor classify gets the button alone.
 */
function actionHint(tools: ScreenTools, organizationId: string): HTMLElement {
  const { can, dom } = tools;
  const suspend = can("organization:suspend");
  const classify = can("organization:classify");
  const button = newCaseLink(dom, organizationId);
  if (!(suspend || classify)) {
    return button;
  }
  let text = OPEN_TO_SUSPEND_OR_CLASSIFY;
  if (!classify) {
    text = OPEN_TO_SUSPEND;
  } else if (!suspend) {
    text = OPEN_TO_CLASSIFY;
  }
  return dom.el(
    "div",
    { class: "hint-row" },
    dom.el("p", { class: "hint" }, text),
    button
  );
}

/**
 * "Casos desta loja" (design §2.3): the store's open support cases, read when the screen opens (the list is not
 * audited), each a link to the case, where the actions are; with none, the way to open one. A failed read offers the
 * same read again, which the operator asks for, so its result takes the focus.
 */
function storeCases(tools: ScreenTools, organizationId: string): HTMLElement {
  const { api, dom } = tools;
  const notice = createNotice(dom);
  const list = dom.el("ul", { class: "case-list", hidden: "" });
  const rereadBox = dom.el("div", { hidden: "" });
  const reread = dom.el(
    "button",
    { class: "secondary", type: "button" },
    "Reler os atendimentos"
  );
  let reading = false;
  const showReread = (shown: boolean) => {
    if (shown) {
      dom.fill(rereadBox, reread);
      rereadBox.removeAttribute("hidden");
    } else {
      dom.fill(rereadBox);
      rereadBox.setAttribute("hidden", "");
    }
  };
  const load = async (asked: boolean) => {
    reading = true;
    reread.setAttribute("aria-disabled", "true");
    notice.status("Buscando os atendimentos abertos desta loja…");
    const failed = (text: string, canReread: boolean) => {
      if (asked) {
        notice.alert(text);
      } else {
        notice.readFailed(text);
      }
      showReread(canReread);
    };
    const parameters = new URLSearchParams({
      limit: CASES_PAGE,
      organizationId,
      status: "open",
    });
    const answer = await api.get<SupportCasePage>(
      `/api/support-cases?${parameters.toString()}`
    );
    reading = false;
    reread.setAttribute("aria-disabled", "false");
    if (!answer.ok) {
      failed(
        PROBLEM_TEXT[answer.problem === "invalid" ? "failed" : answer.problem],
        !NOT_FIXED_BY_READING.has(answer.problem)
      );
      return;
    }
    if (!Array.isArray(answer.data?.cases)) {
      failed(PROBLEM_TEXT.failed, true);
      return;
    }
    showReread(false);
    const cases = answer.data.cases.filter(
      (item) =>
        item.organizationId === organizationId &&
        item.status === "open" &&
        item.kind === "support"
    );
    dom.fill(
      list,
      ...cases.map((item) =>
        dom.el(
          "li",
          {},
          `Aberto em ${brasiliaMomentText(item.openedAt)} · `,
          dom.el(
            "span",
            { class: "reason", title: labelName(item.reason, 500) },
            labelName(item.reason, REASON_SHOWN)
          ),
          " ",
          caseLink(dom, item)
        )
      )
    );
    const say = asked ? notice.success : notice.status;
    if (cases.length === 0) {
      list.setAttribute("hidden", "");
      say("Nenhum atendimento aberto desta loja.");
    } else {
      list.removeAttribute("hidden");
      say(
        cases.length === 1
          ? "1 atendimento aberto."
          : `${cases.length} atendimentos abertos.`
      );
    }
  };
  reread.addEventListener("click", () => {
    if (!reading) {
      load(true);
    }
  });
  load(false);
  return dom.el(
    "section",
    { "aria-labelledby": "casos-loja-titulo", class: "area" },
    dom.el("h2", { id: "casos-loja-titulo" }, "Atendimentos desta loja"),
    notice.element,
    rereadBox,
    list,
    actionHint(tools, organizationId),
    closedCasesLink(dom, organizationId)
  );
}

/**
 * Cobrança (design §2.3): the refund window of the v1, read by a click with an open case of the store, and the way
 * to the concession, which is an action of the case. The grants in force are in the diagnostics below.
 */
function billingSection(tools: ScreenTools) {
  const { can, dom } = tools;
  const refund = refundWindowView(tools, "inside-card");
  const element = dom.el(
    "section",
    { "aria-labelledby": "cobranca-titulo", class: "area" },
    dom.el("h2", { id: "cobranca-titulo" }, "Cobrança"),
    can("billing:operate")
      ? dom.el(
          "p",
          { class: "hint" },
          "Dar ou encerrar uma liberação temporária de plano é ação do atendimento aberto desta loja. As liberações temporárias em vigor estão em Liberações temporárias, mais abaixo."
        )
      : null,
    refund.element
  );
  return { element, refund };
}

/**
 * Loja (design §2.3): the store of the path, its open cases, its billing and the v1's diagnostics. The store's actions
 * live in its cases, so this screen reads and links, and changes nothing.
 */
export function storeView(tools: ScreenTools): HTMLElement {
  const { api, can, context, dom, now } = tools;
  const { id } = context;
  if (id === null) {
    return dom.el("p", { role: "alert" }, "Esta loja não foi encontrada.");
  }
  const head = dom.el("p", { class: "store-head" }, storeName(dom, "", id));
  const parts: HTMLElement[] = [head];
  if (can("support_case:manage")) {
    parts.push(storeCases(tools, id));
  }
  const billing = billingSection(tools);
  const diagnostics = diagnosticsView(dom, api, now, (organization) => {
    dom.fill(head, storeName(dom, organization.name, organization.id));
    billing.refund.show(organization);
  });
  diagnostics.show({ id, name: "" });
  parts.push(billing.element, diagnostics.element);
  return dom.el("div", { class: "areas" }, ...parts);
}
