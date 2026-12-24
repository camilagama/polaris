import {
  type ApiFailure,
  endAccess,
  giveAccess,
  PROBLEM_TEXT,
  readCustomers,
} from "../api";
import { environmentText, type ScreenTools } from "../app";
import { facts, table } from "../blocks";
import { labelName, storeName } from "../dom";
import {
  buttonRow,
  type EffectKey,
  effectLine,
  recordLine,
} from "../effect-lines";
import { brasiliaMomentText } from "../format";
import { createNotice } from "../notice";
import { RECORD_LABEL } from "../record-label";
import { limitText, writeMayHaveHappened } from "../refusal";
import type {
  MaskedCustomer,
  MaskedCustomerPage,
  SupportCaseDetail,
} from "../types";
import { createReveal, type Reveal } from "./reveal";
import type { StoreActionsCase } from "./store-actions";

export const ACCESS_UNDO =
  'Sim: "Encerrar acesso agora", ou acaba sozinho no prazo. Não se prorroga.';
const ACCESS_AUDIT =
  "O acesso dado fica na auditoria com o seu e-mail e o atendimento.";
const END_EFFECT =
  "O efeito é imediato: a lista de clientes sai da tela e nenhuma página nova é lida com este acesso.";
export const END_ACCESS_UNDO =
  "Sim, com outro acesso: é uma nova decisão, registrada.";
const END_AUDIT =
  "O encerramento fica na auditoria com o seu e-mail e o atendimento.";
export const READ_AUDIT =
  "Cada página de clientes que você lê fica na auditoria, com o seu e-mail e o atendimento (só a quantidade de clientes, nunca os dados).";
const HIDDEN_PAGE = "Releia o atendimento para continuar.";
const REREAD_DONE = "Atendimento relido.";
export const NO_ACCESS = "O acesso acabou ou não foi dado.";
const CASE_CLOSED = "O atendimento está fechado: o acesso acabou com ele.";
export const NO_CUSTOMERS = "Esta loja não tem clientes.";
export const NOTHING_ENDED = "Nada foi encerrado: o acesso já tinha acabado.";
export const ACCESS_UNKNOWN =
  "Não deu para confirmar se o acesso foi dado. Releia o atendimento antes de tentar de novo.";
export const END_UNKNOWN =
  "Não deu para confirmar se o acesso foi encerrado. Releia o atendimento antes de tentar de novo.";
const ACCESS_ENDED = "O acesso acabou.";
const ACCESS_GIVEN = "Acesso dado.";
const OTHER_ACCESS = (expiresAt: string) =>
  `Outro acesso seu a esta loja continua ativo, até ${brasiliaMomentText(expiresAt)}.`;
const RELOAD_FAILED =
  "A ação foi enviada, mas não deu para reler o atendimento. Releia o atendimento antes de continuar.";
const HIDDEN_REREAD_FAILED =
  "Não deu para reler o atendimento agora. Releia o atendimento para continuar.";

/** The durations the page offers: a subset of the server's 5 to 240 minutes, which decides what it accepts. */
export const ACCESS_MINUTES: readonly number[] = [5, 15, 30, 60, 120, 240];
const DEFAULT_MINUTES = 60;

const CASE_GONE = "Este atendimento não foi encontrado. Nada foi dado.";
const REFUSED_ACCESS: Readonly<Record<string, string>> = {
  case_not_open: "O atendimento já está fechado. Nada foi dado.",
  invalid_duration:
    "A duração não foi aceita: use de 5 a 240 minutos. Nada foi dado.",
};

export interface AccessMessage {
  /** Set by an answer to the end of an access: the case is read again, and another access of the operator may be in force. */
  afterEnd?: boolean;
  /** Set by an answer to a given access: the case is read again, and that access may have ended before it is shown. */
  grantId?: string;
  kind: "alert" | "success";
  text: string;
}

export interface AccessView {
  /**
   * The case was closed, and the access with it: what was read is thrown away, the section leaves the screen and an
   * answer still on its way no longer reads the case again, so it cannot take the place of the read after the close.
   */
  closeWithCase: () => void;
  /** Throws away what was read (the case is shown again, or the page leaves): nothing of a customer stays in memory. */
  discard: () => void;
  element: HTMLElement;
  /** Says how the action before ended, once the case is shown again. */
  say: (message: AccessMessage) => void;
}

export interface AccessCase extends StoreActionsCase {
  status: string;
}

interface Hooks {
  /**
   * Reads the whole case again and shows it. "failed" when it could not be read; "setAside" when the screen chose not
   * to draw what was read.
   */
  reload: (message: AccessMessage) => Promise<"failed" | "setAside" | "shown">;
}

interface ActiveAccess {
  expiresAt: string;
  id: string;
}

/** The access of this operator the server says is in force (its clock), the latest to end when there are several. */
function ownAccess(
  grants: SupportCaseDetail["grants"],
  principalId: string
): ActiveAccess | null {
  let found: ActiveAccess | null = null;
  for (const grant of grants) {
    if (
      grant.principalId === principalId &&
      grant.active &&
      grant.revokedAt === null &&
      (found === null ||
        new Date(grant.expiresAt).getTime() >
          new Date(found.expiresAt).getTime())
    ) {
      found = { expiresAt: grant.expiresAt, id: grant.id };
    }
  }
  return found;
}

/** Whether the given access is still one the server says is in force, by the same end `stillActive` compares. */
function grantInForce(
  grants: SupportCaseDetail["grants"],
  grantId: string,
  at: Date
): boolean {
  const grant = grants.find((candidate) => candidate.id === grantId);
  if (grant === undefined || !grant.active || grant.revokedAt !== null) {
    return false;
  }
  return at.getTime() < new Date(grant.expiresAt).getTime();
}

/** The sentence for an access in force, by what the operator may do with it. */
function inUseEffect(canGrant: boolean, canRead: boolean): EffectKey | null {
  if (!canGrant) {
    return canRead ? "accessReadOnly" : null;
  }
  return canRead ? "accessInUse" : "accessEndOnly";
}

function failureText(failure: ApiFailure, notFound: string): string {
  switch (failure.problem) {
    case "forbidden":
      return PROBLEM_TEXT.forbidden;
    case "not_found":
      return notFound;
    case "rate_limited":
      return limitText(failure);
    case "session":
      return PROBLEM_TEXT.session;
    case "conflict":
      return PROBLEM_TEXT.conflict;
    case "network":
    case "unavailable":
      return PROBLEM_TEXT[failure.problem];
    default:
      return PROBLEM_TEXT.failed;
  }
}

/**
 * Acesso aos clientes (corte admin-v2, Parte 5; AC-P5.1 to AC-P5.5): on the screen of a support case, give the
 * operator an access to the store's customers, read them masked as the server masks them, and end the access. The
 * access in force is the one the case's own read says is the operator's (by the database's clock); the end shown is
 * the one the server answered. Reading is a click, a page of at most 50 at a time, and the pages stay only in this
 * page's memory: they leave the DOM when the access ends, is refused, is found past its end or the page is hidden. With
 * no timer for the list, "past its end" is checked, against the end the server gave, at every interaction with the
 * section and when a page of customers arrives, so one that arrives past the end is neither kept nor drawn; the server
 * refuses the read of an access that ended whatever the page shows.
 * Revealing a field is `reveal.ts`, which holds the page's only timer and drops its value on its own.
 */
export function accessView(
  tools: ScreenTools,
  item: AccessCase,
  grants: SupportCaseDetail["grants"],
  hooks: Hooks
): AccessView | null {
  const { api, can, context, dom, now, who } = tools;
  const canGrant = can("tenant_access:grant");
  const canRead = can("tenant_data:read");
  const canReveal = canRead && can("pii:reveal");
  if (!(canGrant || canRead)) {
    return null;
  }
  const open = item.status === "open";
  const notice = createNotice(dom);
  const stateBox = dom.el("div", { class: "access-state" });
  const actionBox = dom.el("div", { class: "access-action" });
  const listBox = dom.el("div", { class: "customers" });
  const controls = new Set<HTMLElement>();
  let endButton: HTMLElement | null = null;
  let access = open ? ownAccess(grants, who.principal.id) : null;
  let customers: MaskedCustomer[] = [];
  let next: string | null = null;
  let listed = false;
  let busy = false;
  let writing = false;
  let closedWithCase = false;
  let turn = 0;
  let minutes = DEFAULT_MINUTES;

  const rereading = new Set<HTMLElement>();

  const setBusy = (on: boolean) => {
    busy = on;
    for (const control of controls) {
      control.setAttribute(
        "aria-disabled",
        String(on || rereading.has(control))
      );
    }
  };

  const control = (text: string, secondary: boolean, onClick: () => void) => {
    const element = dom.el(
      "button",
      secondary ? { class: "secondary", type: "button" } : { type: "button" },
      text
    );
    element.addEventListener("click", () => {
      if (!busy) {
        onClick();
      }
    });
    if (busy) {
      element.setAttribute("aria-disabled", "true");
    }
    controls.add(element);
    return element;
  };

  const reveal: Reveal | null = canReveal
    ? createReveal({
        accessEnded: async (text) => {
          leave();
          await reloadWith({ kind: "alert", text });
        },
        api,
        caseId: item.id,
        control,
        dom,
        expiresAt: () => access?.expiresAt ?? null,
        isBusy: () => busy,
        notice,
        now,
        release: (elements) => {
          for (const element of elements) {
            controls.delete(element);
          }
        },
        review: (lines, effect, undo, audit) =>
          reviewFacts(lines, effect, undo, audit),
        setBusy,
        stillActive: () => stillActive(),
      })
    : null;

  const dropList = () => {
    reveal?.clear();
    customers = [];
    next = null;
    listed = false;
    dom.fill(listBox);
  };

  const renderList = () => {
    if (!listed) {
      dom.fill(listBox);
      return;
    }
    if (customers.length === 0) {
      dom.fill(listBox, dom.el("p", {}, NO_CUSTOMERS));
      return;
    }
    const rows = customers.map((customer) => [
      dom.el("bdi", {}, customer.name),
      customer.email === null
        ? "sem e-mail"
        : dom.el("bdi", {}, customer.email),
      customer.phone === null
        ? "sem telefone"
        : dom.el("bdi", {}, customer.phone),
      customer.hasNotes ? "tem observações" : "sem observações",
      customer.archived ? "arquivado" : "ativo",
      ...(reveal === null ? [] : [reveal.cell(customer)]),
    ]);
    const count = `${customers.length} ${customers.length === 1 ? "cliente lido" : "clientes lidos"}.`;
    dom.fill(
      listBox,
      reveal === null ? null : effectLine(dom, "reveal"),
      table(
        dom,
        "Clientes da loja, mascarados",
        [
          "Nome",
          "E-mail",
          "Telefone",
          "Observações",
          "Situação",
          ...(reveal === null ? [] : ["Dado pessoal"]),
        ],
        rows
      ),
      dom.el("p", { class: "hint" }, count),
      next === null
        ? dom.el("p", { class: "hint" }, "Fim da lista.")
        : control("Carregar mais", true, () => {
            readPage(true);
          })
    );
  };

  const grantState = () =>
    dom.fill(
      stateBox,
      dom.el("p", { class: "hint" }, NO_ACCESS),
      canGrant ? effectLine(dom, "accessGrant") : null,
      canGrant
        ? buttonRow(
            dom,
            control("Dar acesso aos clientes", false, () => {
              notice.clear();
              openForm();
            })
          )
        : null,
      canGrant ? recordLine(dom, ACCESS_AUDIT) : null
    );

  const inUseState = (current: ActiveAccess) => {
    const effect = inUseEffect(canGrant, canRead);
    endButton = canGrant
      ? control("Encerrar acesso agora", true, () => {
          notice.clear();
          reviewEnd();
        })
      : null;
    dom.fill(
      stateBox,
      dom.el(
        "p",
        { class: "hint" },
        `Acesso ativo até ${brasiliaMomentText(current.expiresAt)}. Somente leitura, só clientes; não se prorroga.`
      ),
      effect === null ? null : effectLine(dom, effect),
      buttonRow(
        dom,
        canRead
          ? control(
              listed ? "Atualizar a lista" : "Ver clientes",
              false,
              () => {
                readPage(false);
              }
            )
          : null,
        endButton
      ),
      canRead ? recordLine(dom, READ_AUDIT) : null
    );
  };

  const renderState = () => {
    if (!open) {
      dom.fill(
        stateBox,
        dom.el("p", {}, NO_ACCESS),
        dom.el("p", { class: "hint" }, CASE_CLOSED)
      );
    } else if (access === null) {
      grantState();
    } else {
      inUseState(access);
    }
  };

  const leave = () => {
    turn += 1;
    access = null;
    if (!writing) {
      setBusy(false);
    }
    dropList();
    dom.fill(actionBox);
    renderState();
  };

  const focusIsInLeavingParts = (): boolean => {
    const active = dom.document.activeElement;
    return (
      active !== null &&
      [stateBox, actionBox, listBox, reveal?.element].some((part) =>
        part?.contains(active)
      )
    );
  };

  const backToEndButton = () => {
    dom.fill(actionBox);
    const target =
      endButton !== null && stateBox.contains(endButton)
        ? endButton
        : stateBox.querySelector("button");
    target?.focus();
  };

  /** False, with the list off the screen, when the end the server gave has passed. */
  const stillActive = (): boolean => {
    if (access === null) {
      return false;
    }
    if (now().getTime() < new Date(access.expiresAt).getTime()) {
      return true;
    }
    const hadFocus = focusIsInLeavingParts();
    leave();
    if (hadFocus) {
      notice.success(ACCESS_ENDED);
    } else {
      notice.status(ACCESS_ENDED);
    }
    return false;
  };

  const rereadButton = (read: () => Promise<void>) => {
    let reading = false;
    const element = control("Reler o atendimento", true, async () => {
      if (reading) {
        return;
      }
      reading = true;
      rereading.add(element);
      element.setAttribute("aria-disabled", "true");
      try {
        await read();
      } finally {
        reading = false;
        rereading.delete(element);
        element.setAttribute("aria-disabled", String(busy));
      }
    });
    return element;
  };

  const reloadOrOfferAgain = async (
    message: AccessMessage,
    again: () => Promise<void>,
    failedText: string
  ) => {
    if (closedWithCase) {
      return;
    }
    const read = await hooks.reload(message);
    if (read === "shown") {
      return;
    }
    writing = false;
    leave();
    dom.fill(stateBox, rereadButton(again));
    if (read === "failed") {
      notice.alert(failedText);
    } else if (message.text === REREAD_DONE) {
      notice.clear();
    } else {
      // nothing failed: what is left to say is how the command ended
      notice[message.kind](message.text);
    }
  };

  const reloadWith = (message: AccessMessage): Promise<void> =>
    reloadOrOfferAgain(message, () => reloadWith(message), RELOAD_FAILED);

  const rereadHiddenPage = (): Promise<void> =>
    reloadOrOfferAgain(
      { kind: "success", text: REREAD_DONE },
      () => rereadHiddenPage(),
      HIDDEN_REREAD_FAILED
    );

  const readFailed = async (failure: ApiFailure) => {
    if (
      failure.problem === "forbidden" &&
      failure.code === "tenant_access_denied"
    ) {
      leave();
      await reloadWith({ kind: "alert", text: NO_ACCESS });
      return;
    }
    if (failure.problem === "forbidden" || failure.problem === "session") {
      dropList();
      renderState();
    }
    notice.alert(failureText(failure, "Este atendimento não foi encontrado."));
  };

  const showPage = (page: MaskedCustomerPage, more: boolean) => {
    if (!stillActive()) {
      return;
    }
    customers = more ? [...customers, ...page.customers] : page.customers;
    ({ next } = page);
    listed = true;
    renderState();
    renderList();
    notice.success(
      more ? "Mais clientes lidos." : "Clientes lidos. Estão mascarados."
    );
  };

  async function readPage(more: boolean) {
    if (busy || !stillActive()) {
      return;
    }
    const cursor = more ? next : null;
    if (more && cursor === null) {
      return;
    }
    turn += 1;
    const mine = turn;
    if (!more) {
      reveal?.clear();
    }
    setBusy(true);
    notice.status(more ? "Lendo mais clientes…" : "Lendo os clientes…");
    const answer = await readCustomers(api, item.id, cursor);
    if (mine !== turn) {
      return;
    }
    setBusy(false);
    if (!answer.ok) {
      await readFailed(answer);
      return;
    }
    showPage(answer.data, more);
  }

  const reviewFacts = (
    lines: readonly [string, Node | string][],
    effect: string,
    undo: string,
    audit: string
  ) =>
    facts(dom, [
      ["Ambiente", environmentText(context)],
      ["Loja", storeName(dom, item.organizationName, item.organizationId)],
      [
        "Atendimento",
        `Aberto em ${brasiliaMomentText(item.openedAt)}: ${labelName(item.reason, 120)}`,
      ],
      ...lines,
      ["O que acontece", effect],
      ["Dá para desfazer", undo],
      [RECORD_LABEL, audit],
    ]);

  const sendGrant = async () => {
    writing = true;
    setBusy(true);
    notice.status("Dando o acesso…");
    const answer = await giveAccess(api, item.id, minutes);
    if (answer.ok) {
      await reloadWith({
        kind: "success",
        grantId: answer.data.id,
        text: `${ACCESS_GIVEN} Acaba em ${brasiliaMomentText(answer.data.expiresAt)}. Use Ver clientes para ler a lista.`,
      });
      return;
    }
    writing = false;
    setBusy(false);
    if (writeMayHaveHappened(answer)) {
      notice.alert(ACCESS_UNKNOWN);
      dom.fill(
        actionBox,
        rereadButton(() => reloadWith({ kind: "alert", text: ACCESS_UNKNOWN }))
      );
      return;
    }
    const text =
      answer.problem === "invalid"
        ? (REFUSED_ACCESS[answer.code ?? ""] ??
          "O pedido não foi aceito. Nada foi dado.")
        : failureText(answer, CASE_GONE);
    if (answer.code === "case_not_open") {
      await reloadWith({ kind: "alert", text });
      return;
    }
    notice.alert(text);
  };

  function reviewGrant() {
    const heading = dom.el(
      "h4",
      { id: "acesso-revisao", tabindex: "-1" },
      "Revise antes de dar o acesso"
    );
    const confirm = control("Confirmar acesso", false, () => {
      sendGrant();
    });
    const back = control("Voltar", true, () => {
      openForm();
    });
    dom.fill(
      actionBox,
      heading,
      reviewFacts(
        [["Duração", `${minutes} minutos`]],
        `Você passa a ver os clientes desta loja, com nome, e-mail e telefone mascarados, por ${minutes} minutos. Somente leitura, só neste atendimento. Não mostra vendas nem produtos.`,
        ACCESS_UNDO,
        ACCESS_AUDIT
      ),
      dom.el(
        "p",
        { class: "hint" },
        "O prazo conta da confirmação; a hora em que o acesso acaba é a que o Admin devolve depois."
      ),
      dom.el("div", { class: "button-row" }, confirm, back)
    );
    heading.focus();
  }

  function openForm() {
    const select = dom.el(
      "select",
      { id: "acesso-minutos", name: "minutos" },
      ...ACCESS_MINUTES.map((value) =>
        dom.el("option", { value: String(value) }, `${value} minutos`)
      )
    );
    select.value = String(minutes);
    const review = dom.el("button", { type: "submit" }, "Revisar o acesso");
    const cancel = control("Cancelar", true, () => {
      dom.fill(actionBox);
      stateBox.querySelector("button")?.focus();
    });
    const form = dom.el(
      "form",
      { class: "search", novalidate: "" },
      dom.el("label", { for: "acesso-minutos" }, "Duração do acesso"),
      select,
      dom.el("div", { class: "button-row" }, review, cancel)
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const chosen = Number(select.value);
      if (busy || !ACCESS_MINUTES.includes(chosen)) {
        return;
      }
      minutes = chosen;
      reviewGrant();
    });
    dom.fill(
      actionBox,
      dom.el("h4", { id: "acesso-formulario" }, "Dar acesso aos clientes"),
      form
    );
    select.focus();
  }

  const sendEnd = async (grantId: string) => {
    writing = true;
    setBusy(true);
    notice.status("Encerrando o acesso…");
    const answer = await endAccess(api, grantId);
    if (answer.ok) {
      dropList();
      await reloadWith(
        answer.data.revoked
          ? {
              afterEnd: true,
              kind: "success",
              text: "Acesso encerrado. A lista de clientes saiu da tela.",
            }
          : { afterEnd: true, kind: "alert", text: NOTHING_ENDED }
      );
      return;
    }
    writing = false;
    setBusy(false);
    if (writeMayHaveHappened(answer)) {
      notice.alert(END_UNKNOWN);
      dom.fill(
        actionBox,
        rereadButton(() => reloadWith({ kind: "alert", text: END_UNKNOWN }))
      );
      return;
    }
    if (answer.problem === "not_found") {
      dropList();
      await reloadWith({ afterEnd: true, kind: "alert", text: NOTHING_ENDED });
      return;
    }
    notice.alert(failureText(answer, NOTHING_ENDED));
  };

  function reviewEnd() {
    if (!stillActive() || access === null) {
      return;
    }
    const grantId = access.id;
    const heading = dom.el(
      "h4",
      { id: "acesso-encerrar", tabindex: "-1" },
      "Revise antes de encerrar o acesso"
    );
    const confirm = control("Confirmar encerramento do acesso", false, () => {
      sendEnd(grantId);
    });
    const back = control("Voltar", true, backToEndButton);
    dom.fill(
      actionBox,
      heading,
      reviewFacts(
        [
          [
            "Acesso",
            `Ativo até ${brasiliaMomentText(access.expiresAt)}, somente leitura`,
          ],
        ],
        END_EFFECT,
        END_ACCESS_UNDO,
        END_AUDIT
      ),
      dom.el("div", { class: "button-row" }, confirm, back)
    );
    heading.focus();
  }

  renderState();
  const section = dom.el(
    "section",
    { "aria-labelledby": "acesso-titulo", class: "action-panel" },
    dom.el("h3", { id: "acesso-titulo" }, "Ver clientes da loja"),
    notice.element,
    stateBox,
    actionBox,
    reveal?.element,
    listBox
  );
  for (const type of ["focusin", "pointerdown", "keydown"]) {
    section.addEventListener(type, () => {
      stillActive();
    });
  }
  const onVisible = () => {
    if (!dom.document.hidden) {
      stillActive();
    }
  };
  const onFocus = () => {
    stillActive();
  };
  const discard = () => {
    turn += 1;
    access = null;
    writing = false;
    setBusy(false);
    dropList();
    dom.fill(actionBox);
    dom.document.defaultView?.removeEventListener("pagehide", onHide);
    dom.document.defaultView?.removeEventListener("focus", onFocus);
    dom.document.removeEventListener("visibilitychange", onVisible);
  };
  const onHide = () => {
    discard();
    dom.fill(
      stateBox,
      dom.el("p", {}, HIDDEN_PAGE),
      rereadButton(rereadHiddenPage)
    );
  };
  const closeWithCase = () => {
    closedWithCase = true;
    discard();
    section.setAttribute("hidden", "");
  };
  dom.document.defaultView?.addEventListener("pagehide", onHide);
  dom.document.defaultView?.addEventListener("focus", onFocus);
  dom.document.addEventListener("visibilitychange", onVisible);
  return {
    closeWithCase,
    discard,
    element: section,
    say: (message) => {
      let { text } = message;
      if (
        message.grantId !== undefined &&
        !grantInForce(grants, message.grantId, now())
      ) {
        stillActive();
        text = `${ACCESS_GIVEN} ${ACCESS_ENDED}`;
      }
      if (message.afterEnd && access !== null) {
        text = stillActive()
          ? `${text} ${OTHER_ACCESS(access.expiresAt)}`
          : `${text} ${ACCESS_ENDED}`;
      }
      if (message.kind === "success") {
        notice.success(text);
      } else {
        notice.alert(text);
      }
    },
  };
}
