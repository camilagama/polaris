import { PROBLEM_TEXT, sendProviderCommand } from "../api";
import type { ScreenTools } from "../app";
import { facts } from "../blocks";
import { hasControlCharacter, labelName, storeName } from "../dom";
import { effectLine, recordLine } from "../effect-lines";
import {
  billingStateText,
  brasiliaMomentText,
  calendarDayText,
  lastDayText,
  methodText,
  minutesText,
  moneyText,
} from "../format";
import { MAX_REASON_LENGTH } from "../grant-limits";
import type { Notice } from "../notice";
import { RECORD_LABEL } from "../record-label";
import {
  AMOUNT_PATTERN,
  amountChangedText,
  amountMismatchText,
  CANCEL_AUDIT,
  CANCEL_BUTTON,
  CANCEL_CONFIRM,
  CANCEL_TITLE,
  CASE_GONE,
  cancelEffectText,
  cancelUndoText,
  environmentLine,
  IN_PROGRESS,
  limitReachedText,
  NO_CHARGE,
  NO_CURRENT_AMOUNT,
  NO_RENEWAL,
  NOT_ACCEPTED,
  NOTHING_TO_DO,
  OUTCOME_NOT_RECORDED,
  PIX_OUTSIDE,
  PROVIDER_NOT_HERE,
  REASON_HINT,
  REFUND_AUDIT,
  REFUND_HELD,
  REFUND_LIMIT,
  REFUND_NEEDS_OTHER_PERMISSION,
  REFUND_TITLE,
  REFUND_UNDO,
  RENEWAL_ALREADY_CANCELLED,
  REREAD_BUTTON,
  RESULT_TEXT,
  RETRY_BUTTON,
  RENEWAL_LABEL,
  MAYBE_SENT_HINT,
  NOT_RECORDED_SUFFIX,
  refundEffectText,
  type SettledResult,
  UNKNOWN_HINT,
  UNKNOWN_OUTCOME,
  WAITING_ANSWER,
  WRITE_MAY_HAVE_HAPPENED,
} from "../refund-words";
import { limitText, writeMayHaveHappened } from "../refusal";
import { textCount } from "../text-count";
import type { RefundWindowView } from "../types";
import { NO_PERSONAL_DATA } from "./privacy-form";
import type { CaseChoice } from "./support-case";

const BILLING_RECORD =
  "Cada ação fica na auditoria com o seu e-mail e o atendimento; o motivo fica no registro de cobrança.";

type Kind = "cancel" | "refund";

/** What the area says after it reads the billing again, which every definite answer does. */
export interface After {
  /** The operator asked for this read: it is not the one that follows an answer by itself. */
  asked?: boolean;
  /**
   * The refund stays off for this store until the page is loaded again: the server found a divergence
   * (`amount_mismatch`), and another click would only spend one of the operator's 3 refunds an hour on it.
   */
  holdRefund?: boolean;
  kind: "alert" | "success";
  /** The refund's confirmation opens again, with this reason, over the amount the new read gives (`amount_changed`). */
  reopenRefund?: { from: string | null; reason: string };
  text: string | ((view: RefundWindowView) => string);
}

/**
 * The commands of one store sent and not closed by an answer, by their content. `mayHaveRun`: an answer left open
 * whether the provider did it, so the ID stays even if a later send is refused.
 */
export type SentCommands = Map<
  string,
  { commandId: string; mayHaveRun: boolean }
>;

export interface BillingActionsOptions {
  /** Turns the area's own buttons off while a command is on its way, so nothing else is asked meanwhile. */
  busy: (on: boolean) => void;
  choice: CaseChoice;
  /** Level of the review's title: one below the section that holds the actions. */
  reviewHeading?: "h4" | "h5";
  notice: Notice;
  organization: { id: string; name: string };
  /** The refund was held for this store (`After.holdRefund`): no refund button, with the reason. */
  refundHeld?: boolean;
  /** Kept by the caller, since this panel is remade at every read. */
  sent: SentCommands;
  settled: (after: After) => void;
  /** Says an answer that leaves the command open: the area knows whether this panel is still on the screen. */
  unclosed: (text: string) => void;
  view: RefundWindowView;
  /** A command of this store is still on its way, sent by a panel that left the screen: the actions wait for it. */
  waiting?: boolean;
}

export interface BillingActions {
  element: HTMLElement;
  openRefund: (reason: string) => void;
  /** The answer this panel was waiting for arrived. */
  release: () => void;
}

/** The confirmation the operator opened. */
interface Draft {
  /** The content this confirmation last sent, the key of its command ID. */
  content: string | null;
  input: HTMLInputElement;
  kind: Kind;
  reason: string;
  /** A send has no definite answer (unknown or in progress): the same command goes again, with the same reason. */
  sent: boolean;
  /** The hint and the re-read button are already on the screen. */
  uncertainShown: boolean;
}

const ALERT_RESULTS: ReadonlySet<SettledResult> = new Set([
  "not_linked",
  "refund_not_supported",
]);

function paidState(view: RefundWindowView): boolean {
  return view.state === "active" || view.state === "grace";
}

/**
 * The amount that goes to the server is the charge in force as the read gave it, as `money.md` writes it: nothing
 * else is offered. It is not the authority: the server reads the charge again at the provider, and answers
 * `amount_changed` (the read was old) or `amount_mismatch` (the record and the provider disagree).
 */
function currentChargeAmountOf(view: RefundWindowView): string | null {
  const amount = view.currentChargeAmount;
  return paidState(view) &&
    amount !== null &&
    AMOUNT_PATTERN.test(amount) &&
    amount !== "0.00"
    ? amount
    : null;
}

/** Why the refund is not offered, in the order the operator can act on it; null when it is. */
function refundHintOf(
  view: RefundWindowView,
  state: { amount: string | null; held: boolean; mayRefund: boolean }
): string | null {
  if (state.amount === null) {
    return paidState(view) && view.currentChargeAmount === null
      ? NO_CURRENT_AMOUNT
      : NO_CHARGE;
  }
  if (state.held) {
    return REFUND_HELD;
  }
  if (!view.refundsHere) {
    return view.method === "pix_automatic" ? PIX_OUTSIDE : PROVIDER_NOT_HERE;
  }
  return state.mayRefund ? null : REFUND_NEEDS_OTHER_PERMISSION;
}

function reasonProblem(reason: string): string | null {
  if (reason === "") {
    return "Escreva o motivo.";
  }
  if ([...reason].length > MAX_REASON_LENGTH) {
    return `O motivo aceita até ${MAX_REASON_LENGTH} caracteres.`;
  }
  if (hasControlCharacter(reason)) {
    return "O motivo não aceita caracteres de controle nem quebra de linha.";
  }
  return null;
}

function renewalLine(renewal: RefundWindowView["renewal"]): string {
  if (renewal.status === "renewing") {
    return renewal.renewsOn === null
      ? "Viva: renova no fim do período pago"
      : `Viva: renova em ${calendarDayText(renewal.renewsOn)}`;
  }
  if (renewal.status === "cancelled") {
    return `Cancelada: o acesso pago vai até ${lastDayText(renewal.accessUntil)}`;
  }
  return "Não há renovação";
}

export { renewalLine };

/**
 * The two actions of the billing of a support case (ADR 0105), each reviewed in a step of its
 * own: cancel the renewal, and refund the period in force at the amount of the charge in force (which cancels the renewal first). The page offers only
 * what the read says is possible and the operator may do; the server decides again at every command. The command ID is
 * made when a content is first sent and kept in `sent` until an answer closes the command (or refuses that first send),
 * so a repeat after "we do not know" is the same command; "Voltar" gives up the one just sent and reading the billing
 * again gives up the store's, to start another. The amount sent is the amount read and shown, never one typed or worked
 * out. One request per click: the buttons answer `aria-disabled` while it is on its way.
 */
export function billingActionsView(
  tools: ScreenTools,
  options: BillingActionsOptions
): BillingActions {
  const { api, can, context, dom } = tools;
  const { choice, notice, organization, view } = options;
  const amount = currentChargeAmountOf(view);
  const box = dom.el("div", { class: "grant-action" });
  let sending = false;
  let waiting = options.waiting === true;
  const pathOf = (kind: Kind) => {
    const base = `/api/support-cases/${encodeURIComponent(choice.id)}`;
    return kind === "cancel"
      ? `${base}/billing/cancel-renewal`
      : `${base}/billing/refund`;
  };
  const accessUntil =
    view.renewal.accessUntil === null
      ? null
      : lastDayText(view.renewal.accessUntil);
  const resubscribeFrom =
    view.renewal.resubscribeFrom === null
      ? null
      : lastDayText(view.renewal.resubscribeFrom);

  const button = (text: string, secondary: boolean, onClick: () => void) => {
    const element = dom.el(
      "button",
      secondary ? { class: "secondary", type: "button" } : { type: "button" },
      text
    );
    element.addEventListener("click", () => {
      if (!sending) {
        onClick();
      }
    });
    return element;
  };

  const environment = () => {
    const line = environmentLine(context.environment);
    return context.environment === "production"
      ? dom.el("span", { class: "warning" }, line)
      : line;
  };

  const reviewFacts = (
    lines: readonly [string, Node | string][],
    effect: string,
    undo: string,
    audit: string
  ) =>
    facts(dom, [
      ["Ambiente", environment()],
      ["Loja", storeName(dom, organization.name, organization.id)],
      [
        "Atendimento",
        `Aberto em ${brasiliaMomentText(choice.openedAt)}: ${labelName(choice.reason, 120)}`,
      ],
      ...lines,
      ["O que acontece", effect],
      ["Dá para desfazer", undo],
      [RECORD_LABEL, audit],
    ]);

  const reasonField = (prefill: string) => {
    const input = dom.el("input", {
      "aria-describedby":
        "cobranca-motivo-erro cobranca-motivo-contador cobranca-motivo-dica",
      autocomplete: "off",
      id: "cobranca-motivo",
      name: "motivo",
      required: "",
      type: "text",
    });
    input.value = prefill;
    const error = dom.el("p", {
      "aria-live": "polite",
      class: "field-error",
      id: "cobranca-motivo-erro",
      tabindex: "-1",
    });
    const { counter, count, warning } = textCount(
      dom,
      "cobranca-motivo",
      "Motivo",
      MAX_REASON_LENGTH
    );
    input.addEventListener("input", () => {
      count(input.value);
      error.textContent = "";
      input.removeAttribute("aria-invalid");
    });
    count(prefill);
    return {
      element: dom.el(
        "div",
        { class: "search case-form" },
        dom.el("label", { for: "cobranca-motivo" }, "Motivo"),
        input,
        error,
        counter,
        warning,
        dom.el(
          "p",
          { class: "hint", id: "cobranca-motivo-dica" },
          `${REASON_HINT} ${NO_PERSONAL_DATA}`
        )
      ),
      error,
      input,
    };
  };

  const openers: Partial<Record<Kind, HTMLElement>> = {};

  const giveUp = (current: Draft) => {
    if (current.content !== null) {
      options.sent.delete(current.content);
    }
  };

  const close = (kind: Kind) => {
    dom.fill(box);
    (openers[kind] ?? buttonsRow.querySelector("button"))?.focus();
  };

  const lock = (buttons: HTMLElement[], locked: boolean) => {
    for (const element of buttons) {
      element.setAttribute("aria-disabled", String(locked));
    }
    options.busy(locked);
  };

  const failureText = (
    kind: Kind,
    failure: Parameters<typeof limitText>[0]
  ) => {
    switch (failure.problem) {
      case "rate_limited":
        return kind === "refund"
          ? limitReachedText(
              failure.retryAfterSeconds === undefined
                ? null
                : minutesText(failure.retryAfterSeconds)
            )
          : limitText(failure);
      case "forbidden":
        return PROBLEM_TEXT.forbidden;
      case "session":
        return PROBLEM_TEXT.session;
      case "not_found":
        return CASE_GONE;
      case "invalid":
        return NOT_ACCEPTED;
      default:
        return PROBLEM_TEXT.failed;
    }
  };

  const amountChanged = (current: Draft) => {
    options.settled({
      kind: "alert",
      reopenRefund: { from: view.currentChargeAmount, reason: current.reason },
      text: (fresh) =>
        amountChangedText(
          fresh.currentChargeAmount === null
            ? null
            : moneyText(fresh.currentChargeAmount),
          fresh.currentChargeAmount === view.currentChargeAmount
        ),
    });
  };

  const amountMismatch = () => {
    options.settled({
      holdRefund: true,
      kind: "alert",
      text: (fresh) =>
        amountMismatchText(
          fresh.currentChargeAmount === null
            ? null
            : moneyText(fresh.currentChargeAmount)
        ),
    });
  };

  const definite = (result: SettledResult, outcomeRecorded: boolean) => {
    const text = RESULT_TEXT[result]({
      accessUntil,
      amount: moneyText(amount),
    });
    if (outcomeRecorded) {
      options.settled({
        kind: ALERT_RESULTS.has(result) ? "alert" : "success",
        text,
      });
      return;
    }
    options.settled({
      kind: "alert",
      text:
        result === "cancelled" || result === "refund_requested"
          ? OUTCOME_NOT_RECORDED
          : `${text} ${NOT_RECORDED_SUFFIX}`,
    });
  };

  const send = async (current: Draft, buttons: HTMLElement[]) => {
    const charged: { expectedAmount?: string } =
      current.kind === "refund" && amount !== null
        ? { expectedAmount: amount }
        : {};
    const content = JSON.stringify([
      choice.id,
      current.kind,
      charged.expectedAmount,
      current.reason,
    ]);
    const command = options.sent.get(content) ?? {
      commandId: crypto.randomUUID(),
      mayHaveRun: false,
    };
    options.sent.set(content, command);
    current.content = content;
    sending = true;
    lock(buttons, true);
    notice.status(
      current.kind === "cancel"
        ? "Cancelando a renovação…"
        : "Pedindo o reembolso ao provedor…"
    );
    const outcome = await sendProviderCommand(api, pathOf(current.kind), {
      commandId: command.commandId,
      ...charged,
      reason: current.reason,
    });
    sending = false;
    lock(buttons, false);
    if (outcome.kind === "result") {
      switch (outcome.result) {
        case "provider_unavailable":
          command.mayHaveRun = true;
          unknown(current, UNKNOWN_OUTCOME, UNKNOWN_HINT, buttons);
          return;
        case "command_in_progress":
          command.mayHaveRun = true;
          freeze(current);
          options.unclosed(IN_PROGRESS);
          return;
        default:
          options.sent.delete(content);
      }
      if (outcome.result === "amount_changed") {
        amountChanged(current);
      } else if (outcome.result === "amount_mismatch") {
        amountMismatch();
      } else {
        definite(outcome.result, outcome.outcomeRecorded);
      }
      return;
    }
    if (writeMayHaveHappened(outcome.problem)) {
      command.mayHaveRun = true;
      unknown(current, WRITE_MAY_HAVE_HAPPENED, MAYBE_SENT_HINT, buttons);
      return;
    }
    // a refusal before anything ran only makes a new command if no send of this ID may have reached the provider
    if (!command.mayHaveRun) {
      options.sent.delete(content);
    }
    options.unclosed(failureText(current.kind, outcome.problem));
  };

  /** The reason of a command that may be running stays as it was sent: a repeat is the same command. */
  function freeze(current: Draft) {
    current.input.setAttribute("aria-readonly", "true");
    current.input.readOnly = true;
    current.sent = true;
  }

  /** The outcome is not known: the confirmation stays as it was and the same command can go again. */
  function unknown(
    current: Draft,
    text: string,
    hint: string,
    buttons: HTMLElement[]
  ) {
    options.unclosed(text);
    buttons[0]?.replaceChildren(RETRY_BUTTON);
    if (!current.uncertainShown) {
      current.uncertainShown = true;
      box.append(
        dom.el("p", { class: "hint", id: "cobranca-incerto" }, hint),
        button(REREAD_BUTTON, true, () => {
          options.sent.clear();
          options.settled({
            asked: true,
            kind: "success",
            text: "Cobrança lida de novo.",
          });
        })
      );
    }
    freeze(current);
  }

  const review = (kind: Kind, prefill = "") => {
    notice.clear();
    const field = reasonField(prefill);
    const current: Draft = {
      content: null,
      input: field.input,
      kind,
      reason: "",
      sent: false,
      uncertainShown: false,
    };
    const heading = dom.el(
      options.reviewHeading ?? "h4",
      { id: "cobranca-revisao", tabindex: "-1" },
      kind === "cancel" ? CANCEL_TITLE : REFUND_TITLE
    );
    const money = moneyText(amount);
    const confirm = dom.el(
      "button",
      { class: "destructive", type: "button" },
      kind === "cancel" ? CANCEL_CONFIRM : `Reembolsar ${money}`
    );
    const back = button("Voltar", true, () => {
      giveUp(current);
      close(kind);
    });
    const buttons = [confirm, back];
    confirm.addEventListener("click", () => {
      if (sending) {
        return;
      }
      if (!current.sent) {
        const typed = field.input.value.trim();
        const problem = reasonProblem(typed);
        field.error.textContent = problem ?? "";
        if (problem !== null) {
          field.input.setAttribute("aria-invalid", "true");
          field.input.focus();
          return;
        }
        field.input.removeAttribute("aria-invalid");
        current.reason = typed;
      }
      send(current, buttons);
    });
    const lines: [string, Node | string][] =
      kind === "cancel"
        ? [
            [
              "Assinatura",
              `${methodText(view.method)}, ${billingStateText(view.state)}`,
            ],
            [RENEWAL_LABEL, renewalLine(view.renewal)],
          ]
        : [
            ["Valor a reembolsar", dom.el("span", { class: "money" }, money)],
            ["Cobrança", `Cobrança em vigor, ${methodText(view.method)}`],
            [RENEWAL_LABEL, renewalLine(view.renewal)],
          ];
    dom.fill(
      box,
      heading,
      reviewFacts(
        lines,
        kind === "cancel"
          ? cancelEffectText(accessUntil)
          : refundEffectText(money),
        kind === "cancel" ? cancelUndoText(resubscribeFrom) : REFUND_UNDO,
        kind === "cancel" ? CANCEL_AUDIT : REFUND_AUDIT
      ),
      kind === "refund" ? dom.el("p", { class: "hint" }, REFUND_LIMIT) : null,
      field.element,
      dom.el("div", { class: "button-row" }, confirm, back)
    );
    heading.focus();
  };

  const opener = (text: string, kind: Kind) => {
    const control = button(text, true, () => {
      if (!waiting) {
        review(kind);
      }
    });
    if (waiting) {
      control.setAttribute("aria-disabled", "true");
      control.setAttribute("aria-describedby", "cobranca-aguardando");
    }
    return control;
  };

  const canCancel =
    can("billing:operate") && view.renewal.status === "renewing";
  const held = options.refundHeld === true;
  const canRefund =
    can("billing:refund") && amount !== null && view.refundsHere && !held;
  const buttonsRow = dom.el("div", { class: "button-row" });
  if (canCancel) {
    openers.cancel = opener(CANCEL_BUTTON, "cancel");
    buttonsRow.append(openers.cancel);
  }
  if (canRefund) {
    openers.refund = opener(`Reembolsar ${moneyText(amount)}`, "refund");
    buttonsRow.append(openers.refund);
  }

  const hints: string[] = [];
  if (!canCancel) {
    hints.push(
      view.renewal.status === "cancelled"
        ? RENEWAL_ALREADY_CANCELLED
        : NO_RENEWAL
    );
  }
  const refundHint = refundHintOf(view, {
    amount,
    held,
    mayRefund: can("billing:refund"),
  });
  if (refundHint !== null) {
    hints.push(refundHint);
  }
  if (!(canCancel || canRefund) && amount === null) {
    hints.push(NOTHING_TO_DO);
  }

  const waitingHint =
    waiting && (canCancel || canRefund)
      ? dom.el(
          "p",
          { class: "hint", id: "cobranca-aguardando" },
          WAITING_ANSWER
        )
      : null;
  const element = dom.el(
    "div",
    { class: "billing-actions" },
    ...hints.map((text) => dom.el("p", { class: "hint" }, text)),
    canCancel ? effectLine(dom, "cancelRenewal") : null,
    canRefund ? effectLine(dom, "refund") : null,
    waitingHint,
    buttonsRow,
    canCancel || canRefund ? recordLine(dom, BILLING_RECORD) : null,
    box
  );
  return {
    element,
    openRefund: (reason) => {
      if (canRefund) {
        review("refund", reason);
      }
    },
    release: () => {
      waiting = false;
      waitingHint?.setAttribute("hidden", "");
      for (const control of Object.values(openers)) {
        control.removeAttribute("aria-disabled");
        control.removeAttribute("aria-describedby");
      }
    },
  };
}
