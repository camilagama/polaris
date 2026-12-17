import { PROBLEM_TEXT } from "../api";
import type { ScreenTools } from "../app";
import { storeName } from "../dom";
import { createNotice } from "../notice";
import { writeMayHaveHappened } from "../refusal";
import { textCount } from "../text-count";
import type {
  OpenedSupportCase,
  OrganizationPage,
  OrganizationSummary,
} from "../types";
import { casePath } from "./case-links";
import { organizationsView } from "./organizations";
import {
  MAX_REASON_LENGTH,
  openProblemText,
  reasonProblem,
} from "./support-case";

interface Choice {
  id: string;
  name: string | null;
}

/**
 * Abrir atendimento (AC-P1.5): a store chosen (from the store's screen, `?loja=`, or by the search here) and a
 * reason of 1 to 500 characters with its counter, sent as JSON in the body. Only the support kind is offered: a
 * privacy case has its own workflow. The case opened is shown on its own screen, which is where it is used.
 */
export function newCaseView(tools: ScreenTools): HTMLElement {
  const { api, can, context, dom, navigate } = tools;
  const notice = createNotice(dom);
  const chosenLine = dom.el(
    "p",
    { class: "chosen", id: "caso-loja" },
    "Nenhuma loja escolhida."
  );
  const reason = dom.el("input", {
    "aria-describedby": "motivo-erro motivo-contador motivo-dica",
    autocomplete: "off",
    id: "motivo",
    name: "motivo",
    required: "",
    type: "text",
  });
  const reasonError = dom.el("p", {
    "aria-live": "polite",
    class: "field-error",
    id: "motivo-erro",
  });
  const { counter, count, warning } = textCount(
    dom,
    "motivo",
    "Motivo",
    MAX_REASON_LENGTH
  );
  const openButton = dom.el("button", { type: "submit" }, "Abrir atendimento");
  const form = dom.el(
    "form",
    { class: "search case-form", novalidate: "" },
    dom.el("h3", {}, "Loja do atendimento"),
    chosenLine,
    dom.el("label", { for: "motivo" }, "Motivo"),
    dom.el("div", { class: "search-row" }, reason, openButton),
    reasonError,
    counter,
    warning,
    dom.el(
      "p",
      { class: "hint", id: "motivo-dica" },
      "O motivo fica na auditoria e justifica as ações deste atendimento. Curto e sem dado pessoal do cliente."
    )
  );

  const unconfirmedLink = dom.el(
    "p",
    { hidden: "" },
    dom.el("a", { href: "/casos" }, "Ver os atendimentos abertos")
  );

  let chosen: Choice | null = null;
  let sending = false;
  // once the operator has sent the opening, the notice and the link belong to its answer: a late name read must not replace them
  let requested = false;

  const showUnconfirmedLink = (on: boolean) => {
    if (on) {
      unconfirmedLink.removeAttribute("hidden");
    } else {
      unconfirmedLink.setAttribute("hidden", "");
    }
  };

  const choose = (choice: Choice) => {
    chosen = choice;
    dom.fill(
      chosenLine,
      "Loja: ",
      storeName(dom, choice.name ?? "nome não lido", choice.id)
    );
  };

  const clearReasonError = () => {
    reasonError.textContent = "";
    reason.removeAttribute("aria-invalid");
  };

  const showReasonError = (text: string) => {
    showUnconfirmedLink(false);
    notice.clear();
    reasonError.textContent = text;
    reason.setAttribute("aria-invalid", "true");
    reason.focus();
  };

  const open = async (choice: Choice) => {
    const text = reason.value.trim();
    const problem = reasonProblem(text);
    if (problem !== null) {
      showReasonError(problem);
      return;
    }
    clearReasonError();
    showUnconfirmedLink(false);
    requested = true;
    sending = true;
    openButton.setAttribute("aria-disabled", "true");
    notice.status("Abrindo o atendimento…");
    const answer = await api.post<OpenedSupportCase>("/api/support-cases", {
      kind: "support",
      organizationId: choice.id,
      reason: text,
    });
    const path = answer.ok ? casePath(answer.data?.id) : null;
    if (answer.ok && path !== null) {
      // the button stays off: the screen of the case opened replaces this one
      notice.success("Atendimento aberto. Abrindo o atendimento…");
      navigate(path);
      return;
    }
    sending = false;
    openButton.setAttribute("aria-disabled", "false");
    if (answer.ok) {
      notice.alert(openProblemText("failed"));
      showUnconfirmedLink(true);
    } else if (answer.problem === "invalid") {
      showReasonError(openProblemText(answer.problem));
    } else if (answer.problem === "not_found") {
      notice.alert("Esta loja não foi encontrada.");
    } else {
      notice.alert(openProblemText(answer.problem));
      showUnconfirmedLink(writeMayHaveHappened(answer));
    }
  };

  reason.addEventListener("input", () => {
    clearReasonError();
    count(reason.value);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (sending) {
      return;
    }
    if (chosen === null) {
      notice.alert("Escolha a loja antes de abrir o atendimento.");
      return;
    }
    open(chosen);
  });

  const parts: (HTMLElement | null)[] = [];
  const { store } = context;
  if (store !== null) {
    choose({ id: store, name: null });
    if (can("organization:diagnose")) {
      readName(store);
    }
  } else if (can("organization:diagnose")) {
    parts.push(
      organizationsView(
        dom,
        api,
        (organization: OrganizationSummary) => {
          choose({ id: organization.id, name: organization.name });
          reason.focus();
        },
        "Escolher loja"
      )
    );
  } else {
    dom.fill(
      chosenLine,
      "Sem permissão para buscar loja: abra o atendimento pela tela da loja."
    );
  }

  /** The chosen store's name, by its exact ID (the search, not audited); the case is opened by the ID all the same. */
  async function readName(id: string) {
    const parameters = new URLSearchParams({ limit: "1", query: id });
    const answer = await api.get<OrganizationPage>(
      `/api/organizations?${parameters.toString()}`
    );
    if (!answer.ok) {
      if (!requested) {
        notice.readFailed(PROBLEM_TEXT[answer.problem]);
      }
      return;
    }
    const found = Array.isArray(answer.data?.organizations)
      ? answer.data.organizations.find((item) => item.id === id)
      : undefined;
    if (found === undefined) {
      if (!requested) {
        notice.readFailed("Esta loja não foi encontrada.");
      }
      return;
    }
    if (chosen?.id === id) {
      choose({ id, name: found.name });
    }
  }

  return dom.el(
    "section",
    { "aria-labelledby": "novo-caso-titulo", class: "area" },
    dom.el("h2", { id: "novo-caso-titulo" }, "Novo atendimento de suporte"),
    ...parts,
    form,
    notice.element,
    unconfirmedLink
  );
}
