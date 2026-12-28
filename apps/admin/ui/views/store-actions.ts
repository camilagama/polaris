import { type ApiFailure, PROBLEM_TEXT } from "../api";
import { environmentText, type ScreenTools } from "../app";
import { facts } from "../blocks";
import { labelName, storeName } from "../dom";
import {
  buttonRow,
  type EffectKey,
  effectLine,
  recordLine,
} from "../effect-lines";
import { brasiliaMomentText, brasiliaTime, storeStatusText } from "../format";
import { createNotice } from "../notice";
import {
  lateLine,
  newSend,
  type PanelScreen,
  panelScreen,
  saidElsewhere,
  takeOver,
} from "../panel-screen";
import { RECORD_LABEL } from "../record-label";
import { limitText, writeMayHaveHappened } from "../refusal";
import { reloadNotice } from "../refused-reload";
import type { OrganizationDiagnostics } from "../types";

export const SUSPEND_EFFECTS: readonly string[] = [
  "A loja deixa de abrir para os próprios usuários assim que você confirmar.",
  "Os aparelhos offline perdem a autorização (os acessos offline são revogados) e o que estava guardado neles pode ser recusado ao sincronizar.",
  "A cobrança não muda.",
  "O cliente não é avisado.",
];
export const SUSPEND_UNDO =
  "Sim: Reativar, com um atendimento aberto desta loja. Reativar não devolve os acessos offline revogados.";
const SUSPEND_AUDIT =
  "A suspensão fica na auditoria com o seu e-mail e o atendimento.";
export const REACTIVATE_EFFECT =
  "Reativar desfaz só a suspensão. Loja encerrada continua encerrada.";
export const REACTIVATE_UNDO =
  "Sim: suspender de novo, com um atendimento aberto desta loja.";
const REACTIVATE_AUDIT =
  "A reativação fica na auditoria com o seu e-mail e o atendimento.";
const INTERNAL_AUDIT = "A marcação fica na auditoria com o seu e-mail.";
export const INTERNAL_UNREAD =
  "Marca de loja interna: ainda não lida. A tela só a conhece depois que você marca ou desmarca.";
export const CLOSED_STORE = `Esta loja está encerrada. ${REACTIVATE_EFFECT}`;

type Operation = "reactivate" | "suspend";

interface OperationText {
  audit: string;
  confirm: string;
  confirmLook: Readonly<Record<string, string>>;
  done: string;
  effect: (tools: ScreenTools) => Node;
  open: string;
  review: string;
  route: (caseId: string) => string;
  undo: string;
  unknown: string;
}

const OPERATIONS: Readonly<Record<Operation, OperationText>> = {
  reactivate: {
    audit: REACTIVATE_AUDIT,
    confirm: "Confirmar reativação da loja",
    confirmLook: {},
    done: "Loja reativada",
    effect: ({ dom }) => dom.el("span", {}, REACTIVATE_EFFECT),
    open: "Reativar a loja",
    review: "Revise antes de reativar",
    route: (caseId) => `/api/support-cases/${caseId}/reactivate`,
    undo: REACTIVATE_UNDO,
    unknown:
      "Não deu para confirmar se a loja foi reativada. Releia a situação antes de tentar de novo.",
  },
  suspend: {
    audit: SUSPEND_AUDIT,
    confirm: "Confirmar suspensão da loja",
    confirmLook: { class: "destructive" },
    done: "Loja suspensa",
    effect: ({ dom }) =>
      dom.el(
        "ul",
        { class: "effects" },
        ...SUSPEND_EFFECTS.map((line) => dom.el("li", {}, line))
      ),
    open: "Suspender a loja",
    review: "Revise antes de suspender",
    route: (caseId) => `/api/support-cases/${caseId}/suspend`,
    undo: SUSPEND_UNDO,
    unknown:
      "Não deu para confirmar se a loja foi suspensa. Releia a situação antes de tentar de novo.",
  },
};

/** How a suspension or reactivation ended, as a panel other than the one that sent it says it. */
interface SuspensionAnswer {
  /** The operation a success confirms, which takes away a doubt said about it. */
  confirms: Operation | null;
  problem: boolean;
  /** What becomes of the state on screen: read again, no longer known, or kept. */
  state: "kept" | "reread" | "unknown";
  /** Null when there is nothing to say and only the state changes. */
  text: string | null;
}

interface SuspensionScreen extends PanelScreen<SuspensionAnswer> {
  /** The success of a command sent before the last one, heard since the last one was sent. */
  earlier: { operation: Operation; said: string; send: number } | null;
  /** How the last command sent ended: null while it has no answer, or when none was sent. */
  last: {
    ended: "refused" | "succeeded" | "unknown" | null;
    operation: Operation;
  } | null;
}

/** The same for the internal mark. */
interface InternalAnswer {
  /** The mark the server answered; null when it answered none, and the panel keeps what it knows. */
  internal: boolean | null;
  problem: boolean;
  text: string;
}

/** What the case screen keeps across the store panels it makes. */
export interface StoreScreen {
  /** A panel's command ended: it said the answer on `line`, or says nothing (null). */
  answered: (line: HTMLElement | null) => void;
  internal: PanelScreen<InternalAnswer>;
  suspension: SuspensionScreen;
}

export function storeScreen(
  read: () => number,
  answered: StoreScreen["answered"]
): StoreScreen {
  return {
    answered,
    internal: panelScreen(read),
    suspension: { ...panelScreen(read), earlier: null, last: null },
  };
}

export interface StoreActionPanels {
  internal: HTMLElement | null;
  suspension: HTMLElement | null;
}

export interface StoreActionsCase {
  id: string;
  openedAt: string;
  organizationId: string;
  organizationName: string;
  reason: string;
}

interface Answer {
  changed: boolean;
  revokedLeases?: number;
  status: string;
}

function isAnswer(data: unknown): data is Answer {
  return (
    typeof data === "object" &&
    data !== null &&
    "changed" in data &&
    typeof data.changed === "boolean" &&
    "status" in data &&
    typeof data.status === "string"
  );
}

function isClassification(
  data: unknown
): data is { changed: boolean; internal: boolean } {
  return (
    typeof data === "object" &&
    data !== null &&
    "changed" in data &&
    typeof data.changed === "boolean" &&
    "internal" in data &&
    typeof data.internal === "boolean"
  );
}

/**
 * What a refused command says, in words. 400 here is the case that is no longer open (the page sends no input, and
 * `case_not_open` is the only 400 these routes answer). Suspend and reactivate say `changed: false` instead of a 409;
 * a 409 that arrives anyway gets the generic sentence of the default. A refusal leaves no change behind. The three
 * answers that may hide a write that happened (network, 5xx, an answer the page cannot read) are not here: they have
 * their own sentence and no retry.
 */
function refusalText(failure: ApiFailure): string {
  switch (failure.problem) {
    case "forbidden":
      return PROBLEM_TEXT.forbidden;
    case "not_found":
      return "Este atendimento não foi encontrado.";
    case "invalid":
      return "O atendimento não está mais aberto. Nada foi mudado.";
    case "rate_limited":
      return limitText(failure);
    case "session":
      return PROBLEM_TEXT.session;
    default:
      return PROBLEM_TEXT.conflict;
  }
}

/** What a mark that was not certainly written says; `failure` is null when there is no certain answer. */
function markProblemText(failure: ApiFailure | null): string {
  if (failure === null) {
    return "Não deu para confirmar se a marca foi gravada. Repetir é seguro: tente de novo.";
  }
  if (failure.problem === "invalid") {
    return "O pedido não foi aceito. Recarregue a página.";
  }
  return failure.problem === "not_found"
    ? "Esta loja não foi encontrada."
    : refusalText(failure);
}

/**
 * Loja (corte admin-v2, Parte 3; AC-P3.1 to AC-P3.4): on the screen of an open support case of the store, suspend it,
 * reactivate it and mark it as a store of Polaris itself. Suspending and reactivating are reviewed in two steps and
 * send one request per click; the store's state is read when the panel opens and again, once, after each answer, so
 * what is shown is what the server says now. The mark has no read route: it is shown only once the server has said it.
 * The caller owns `screen` because these panels are remade at every read of the case: an answer that reaches a replaced
 * panel is said by the one on screen, on a line of its own, and a success there reads the state again. Only the last
 * send's answer is said there. The exception is the success of an earlier suspension or reactivation, said while it
 * cannot pass for the latest fact; when the last send is the same operation and gets no certain answer, that success
 * is what is said.
 */
export function storeActionsView(
  tools: ScreenTools,
  item: StoreActionsCase,
  reload: () => Promise<boolean>,
  screen: StoreScreen
): StoreActionPanels {
  const { api, can, context, dom, now } = tools;
  const stateNotice = createNotice(dom);
  const internalNotice = createNotice(dom);
  const lateState = lateLine(dom);
  const lateMark = lateLine(dom);
  const suspensionBox = dom.el("div", { class: "suspension" });
  const internalBox = dom.el("div");
  let status: string | null = null;
  let internal: boolean | null = null;
  let reading = 0;
  let sending = false;
  const refused = reloadNotice(dom, reload, () => sending);
  const { notice } = refused;

  const mayRead = can("organization:diagnose");
  const maySuspend = can("organization:suspend");
  const mayClassify = can("organization:classify");

  const reviewFacts = (text: OperationText) =>
    facts(dom, [
      ["Ambiente", environmentText(context)],
      ["Loja", storeName(dom, item.organizationName, item.organizationId)],
      [
        "Atendimento",
        `Aberto em ${brasiliaMomentText(item.openedAt)}: ${labelName(item.reason, 120)}`,
      ],
      ["O que acontece", text.effect(tools)],
      ["Dá para desfazer", text.undo],
      [RECORD_LABEL, text.audit],
    ]);

  const readState = async (
    focusResult = false,
    fail: (text: string) => void = stateNotice.alert
  ): Promise<boolean> => {
    reading += 1;
    const mine = reading;
    status = null;
    renderSuspension();
    stateNotice.status("Lendo a situação da loja…");
    const answer = await api.get<OrganizationDiagnostics>(
      `/api/organizations/${encodeURIComponent(item.organizationId)}/diagnostics`
    );
    if (mine !== reading) {
      return true;
    }
    const read = answer.ok ? answer.data?.organization : undefined;
    if (
      !answer.ok ||
      read?.id !== item.organizationId ||
      typeof read.status !== "string"
    ) {
      fail(
        answer.ok
          ? PROBLEM_TEXT.failed
          : PROBLEM_TEXT[
              answer.problem === "invalid" ? "failed" : answer.problem
            ]
      );
      renderSuspension();
      return false;
    }
    ({ status } = read);
    const readText = `Situação da loja: ${storeStatusText(status)}. Lida às ${brasiliaTime(now())}.`;
    if (focusResult) {
      stateNotice.success(readText);
    } else {
      stateNotice.status(readText);
    }
    renderSuspension();
    return true;
  };

  const rereadButton = () => {
    const button = dom.el(
      "button",
      { class: "secondary", type: "button" },
      "Reler a situação"
    );
    button.addEventListener("click", () => {
      if (!sending) {
        readState(true);
      }
    });
    return button;
  };

  const loseState = () => {
    // a read still on its way was asked for before the command ended
    reading += 1;
    status = null;
    stateNotice.status("Situação da loja não confirmada.");
    dom.fill(suspensionBox, rereadButton());
  };

  /** Whether a new state takes the focused part off the screen: a control of the state, or a failed read's alert. */
  const stateHasFocus = () => {
    const active = dom.document.activeElement;
    return (
      suspensionBox.contains(active) ||
      (active?.getAttribute("role") === "alert" &&
        stateNotice.element.contains(active))
    );
  };

  /** Takes off the notice a "Não deu para confirmar" about an operation that is now confirmed. */
  const takeDoubtOff = (operation: Operation, confirmation: HTMLElement) => {
    if (notice.element.textContent !== OPERATIONS[operation].unknown) {
      return;
    }
    const focused = notice.element.contains(dom.document.activeElement);
    notice.clear();
    if (focused) {
      confirmation.focus();
    }
  };

  /** A read nobody asked for here: its failure is announced, without moving the focus to it. */
  const rereadUnasked = async (takesFocus: boolean) => {
    const read = await readState(takesFocus, stateNotice.status);
    if (takesFocus && !read) {
      suspensionBox.querySelector("button")?.focus();
    }
  };

  const sayLateState = ({
    confirms,
    problem,
    state,
    text,
  }: SuspensionAnswer) => {
    const focused = state !== "kept" && stateHasFocus();
    const line = text === null ? null : lateState.say(text, problem);
    if (line !== null) {
      if (focused) {
        line.focus();
      }
      if (confirms !== null) {
        takeDoubtOff(confirms, line);
      }
    }
    if (state === "unknown") {
      loseState();
    }
    // a closed case can take the whole state off the panel here, and moves the focus itself
    screen.answered(line);
    if (state === "reread") {
      // with no line to take the focus, the new state takes it, or the way to read it again
      rereadUnasked(focused && line === null && stateHasFocus());
    }
  };

  const sayLateMark = ({ internal: mark, problem, text }: InternalAnswer) => {
    const line = lateMark.say(text, problem);
    if (mark !== null) {
      if (internalBox.contains(dom.document.activeElement)) {
        line.focus();
      }
      internal = mark;
      renderInternal();
    }
    screen.answered(line);
  };

  /** Records a command about to be sent: what was heard of the earlier ones goes. */
  const startSend = (operation: Operation) => {
    const isLast = newSend(screen.suspension);
    const last: NonNullable<SuspensionScreen["last"]> = {
      ended: null,
      operation,
    };
    screen.suspension.earlier = null;
    screen.suspension.last = last;
    return { isLast, last, send: screen.suspension.sends };
  };

  const sendOperation = async (
    operation: Operation,
    buttons: { back: HTMLElement; confirm: HTMLElement }
  ) => {
    const text = OPERATIONS[operation];
    sending = true;
    buttons.confirm.setAttribute("aria-disabled", "true");
    buttons.back.setAttribute("aria-disabled", "true");
    lateState.forget();
    const { isLast, last, send } = startSend(operation);
    notice.status(
      operation === "suspend" ? "Suspendendo a loja…" : "Reativando a loja…"
    );
    const answer = await api.post<Answer>(
      text.route(encodeURIComponent(item.id)),
      {}
    );
    if (answer.ok && isAnswer(answer.data)) {
      const said = doneText(text, answer.data);
      if (isLast()) {
        last.ended = "succeeded";
        await saySuccess(said);
      } else {
        sayEarlier({ operation, said, send });
      }
      sending = false;
      return;
    }
    sending = false;
    // a later send speaks for the screen
    if (!isLast()) {
      screen.answered(null);
      return;
    }
    const failure = answer.ok || writeMayHaveHappened(answer) ? null : answer;
    last.ended = failure === null ? "unknown" : "refused";
    const { earlier } = screen.suspension;
    if (failure === null && earlier?.operation === operation) {
      await saySuccess(earlier.said);
      return;
    }
    sayFailure(text, failure, buttons);
  };

  /** A suspension or reactivation that did not certainly succeed; `failure` is null with no certain answer. */
  const sayFailure = (
    { unknown }: OperationText,
    failure: ApiFailure | null,
    buttons: { back: HTMLElement; confirm: HTMLElement }
  ) => {
    const said = failure === null ? unknown : refusalText(failure);
    const late: SuspensionAnswer = {
      confirms: null,
      problem: true,
      state: failure === null ? "unknown" : "kept",
      text: said,
    };
    if (saidElsewhere(screen.suspension, sayLateState, late)) {
      return;
    }
    if (failure === null) {
      // an earlier success of the opposite operation says nothing about the store now
      lateState.forget();
      notice.alert(said);
      loseState();
    } else {
      buttons.confirm.setAttribute("aria-disabled", "false");
      buttons.back.setAttribute("aria-disabled", "false");
      if (failure.problem === "invalid") {
        refused.offer(said);
      } else {
        notice.alert(said);
      }
    }
    screen.answered(notice.element);
  };

  const doneText = (text: OperationText, data: Answer) => {
    if (!data.changed) {
      return `Nada mudou: a situação da loja é ${storeStatusText(data.status)}.`;
    }
    const said = `${text.done} às ${brasiliaTime(now())}.`;
    const { revokedLeases } = data;
    if (typeof revokedLeases !== "number") {
      return said;
    }
    return `${said} ${revokedLeases === 1 ? "1 autorização offline revogada" : `${revokedLeases} autorizações offline revogadas`}.`;
  };

  const saySuccess = async (said: string) => {
    const late: SuspensionAnswer = {
      confirms: null,
      problem: false,
      state: "reread",
      text: said,
    };
    if (saidElsewhere(screen.suspension, sayLateState, late)) {
      return;
    }
    lateState.forget();
    notice.success(said);
    screen.answered(notice.element);
    await readState();
  };

  /**
   * The success of a command sent before the last one. The state is read again on the panel on screen; the sentence is
   * said only while it cannot pass for the latest fact.
   */
  const sayEarlier = (
    success: NonNullable<SuspensionScreen["earlier"]>
  ): void => {
    const { earlier, last } = screen.suspension;
    const { operation, said, send } = success;
    // answered after the success of a command sent later than it
    const superseded = earlier !== null && earlier.send > send;
    if (!superseded) {
      screen.suspension.earlier = success;
    }
    const outdated =
      superseded ||
      last?.ended === "succeeded" ||
      (last?.ended === "unknown" && last.operation !== operation);
    const late: SuspensionAnswer = {
      confirms: operation,
      problem: false,
      state: "reread",
      text: outdated ? null : said,
    };
    if (outdated) {
      // not kept for the next panel: it would cover the later answer
      screen.suspension.say?.(late);
    } else {
      saidElsewhere(screen.suspension, sayLateState, late);
    }
  };

  const review = (operation: Operation) => {
    const text = OPERATIONS[operation];
    const heading = dom.el(
      "h4",
      { id: "loja-revisao", tabindex: "-1" },
      text.review
    );
    const confirm = dom.el(
      "button",
      { ...text.confirmLook, type: "button" },
      text.confirm
    );
    const back = dom.el(
      "button",
      { class: "secondary", type: "button" },
      "Voltar"
    );
    back.addEventListener("click", () => {
      if (!sending) {
        renderSuspension();
        suspensionBox.querySelector("button")?.focus();
      }
    });
    confirm.addEventListener("click", () => {
      if (!sending) {
        sendOperation(operation, { back, confirm });
      }
    });
    dom.fill(
      suspensionBox,
      heading,
      reviewFacts(text),
      dom.el("div", { class: "button-row" }, confirm, back)
    );
    heading.focus();
  };

  const startButton = (operation: Operation) => {
    const text = OPERATIONS[operation];
    const open = dom.el("button", { type: "button" }, text.open);
    open.addEventListener("click", () => {
      if (!sending) {
        notice.clear();
        review(operation);
      }
    });
    return open;
  };

  function renderSuspension() {
    if (!maySuspend) {
      dom.fill(suspensionBox);
      return;
    }
    if (!mayRead) {
      dom.fill(
        suspensionBox,
        dom.el(
          "p",
          { class: "hint" },
          "Para suspender ou reativar é preciso poder ver a situação da loja."
        )
      );
      return;
    }
    if (status === "active") {
      dom.fill(
        suspensionBox,
        effectLine(dom, "suspend"),
        buttonRow(dom, startButton("suspend")),
        recordLine(dom, SUSPEND_AUDIT)
      );
    } else if (status === "suspended") {
      dom.fill(
        suspensionBox,
        effectLine(dom, "reactivate"),
        buttonRow(dom, startButton("reactivate")),
        recordLine(dom, REACTIVATE_AUDIT)
      );
    } else if (status === "closed") {
      dom.fill(suspensionBox, dom.el("p", { class: "hint" }, CLOSED_STORE));
    } else {
      dom.fill(suspensionBox, rereadButton());
    }
  }

  const classify = async (target: boolean, button: HTMLElement) => {
    sending = true;
    button.setAttribute("aria-disabled", "true");
    lateMark.forget();
    const isLast = newSend(screen.internal);
    internalNotice.status("Gravando a marca da loja…");
    const answer = await api.post<{ changed: boolean; internal: boolean }>(
      `/api/organizations/${encodeURIComponent(item.organizationId)}/classification`,
      { internal: target }
    );
    sending = false;
    // with no read route for the mark, an older answer cannot be told from the one that holds
    if (!isLast()) {
      screen.answered(null);
      return;
    }
    let late: InternalAnswer;
    if (answer.ok && isClassification(answer.data)) {
      const marked = answer.data.internal
        ? "A loja está marcada como interna e saiu do funil de ativação."
        : "A loja não está marcada como interna e voltou ao funil de ativação.";
      late = {
        internal: answer.data.internal,
        problem: false,
        text: answer.data.changed
          ? marked
          : `Nada mudou: já era assim. ${marked}`,
      };
    } else {
      button.setAttribute("aria-disabled", "false");
      const failure = answer.ok || writeMayHaveHappened(answer) ? null : answer;
      late = {
        internal: null,
        problem: true,
        text: markProblemText(failure),
      };
    }
    if (saidElsewhere(screen.internal, sayLateMark, late)) {
      return;
    }
    if (late.internal === null) {
      internalNotice.alert(late.text);
    } else {
      ({ internal } = late);
      renderInternal();
      internalNotice.success(late.text);
    }
    screen.answered(internalNotice.element);
  };

  const classifyButton = (target: boolean, ghost = false) => {
    const button = dom.el(
      "button",
      { class: ghost ? "ghost" : "secondary", type: "button" },
      target ? "Marcar como loja interna do Polaris" : "Desmarcar loja interna"
    );
    button.addEventListener("click", () => {
      if (!sending) {
        classify(target, button);
      }
    });
    return button;
  };

  function renderInternal() {
    if (!mayClassify) {
      dom.fill(internalBox);
      return;
    }
    let stateText = INTERNAL_UNREAD;
    let effect: EffectKey = "internalMarkOrUnmark";
    if (internal !== null) {
      stateText = internal
        ? "Esta loja está marcada como interna."
        : "Esta loja não está marcada como interna.";
      effect = internal ? "internalUnmark" : "internalMark";
    }
    dom.fill(
      internalBox,
      dom.el("p", { class: "hint" }, stateText),
      effectLine(dom, effect),
      buttonRow(
        dom,
        internal === true ? null : classifyButton(true),
        internal === false ? null : classifyButton(false, internal === null)
      ),
      recordLine(dom, INTERNAL_AUDIT)
    );
  }

  renderSuspension();
  renderInternal();
  takeOver(screen.suspension, sayLateState);
  takeOver(screen.internal, sayLateMark);
  // an answer said just above may already have read the state, or left it unknown
  if (maySuspend && mayRead && reading === 0) {
    readState(false, stateNotice.readFailed);
  }
  return {
    internal: mayClassify
      ? dom.el(
          "section",
          { "aria-labelledby": "loja-interna-titulo", class: "action-panel" },
          dom.el("h3", { id: "loja-interna-titulo" }, "Loja interna"),
          internalBox,
          internalNotice.element,
          lateMark.element
        )
      : null,
    suspension: maySuspend
      ? dom.el(
          "section",
          { "aria-labelledby": "loja-acoes-titulo", class: "action-panel" },
          dom.el(
            "h3",
            { id: "loja-acoes-titulo" },
            "Suspender ou reativar a loja"
          ),
          mayRead ? stateNotice.element : null,
          suspensionBox,
          refused.element,
          lateState.element
        )
      : null,
  };
}
