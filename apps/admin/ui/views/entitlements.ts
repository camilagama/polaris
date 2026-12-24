import { type ApiFailure, PROBLEM_TEXT } from "../api";
import { environmentText, type ScreenTools } from "../app";
import { facts, table } from "../blocks";
import { labelName, storeName } from "../dom";
import {
  brasiliaMomentText,
  brasiliaTime,
  entitlementText,
  grantValueText,
} from "../format";
import { buttonRow, effectLine, recordLine } from "../effect-lines";
import { MAX_HOURS, MAX_REASON_LENGTH } from "../grant-limits";
import { createNotice } from "../notice";
import { reloadButton, reloadNotice } from "../refused-reload";
import { RECORD_LABEL } from "../record-label";
import { limitText, writeMayHaveHappened } from "../refusal";
import type {
  EndedEntitlement,
  GrantedEntitlement,
  OrganizationDiagnostics,
} from "../types";
import { isUuid } from "../uuid";
import {
  fingerprintOf,
  GRANT_EXPIRES,
  GRANT_RAISES,
  type GrantFields,
  grantForm,
} from "./grant-form";
import type { StoreActionsCase } from "./store-actions";

const HOUR_MS = 3_600_000;

const hoursText = (hours: number) =>
  `por ${hours} ${hours === 1 ? "hora" : "horas"}`;

export const GRANT_UNDO =
  "Sim: Encerrar liberação temporária. Uma nova liberação temporária é outra decisão registrada.";
const GRANT_AUDIT =
  "A liberação temporária fica na auditoria com o seu e-mail e o atendimento. O motivo digitado fica com ela.";
export const END_UNDO =
  "Não: uma nova liberação temporária é outra decisão registrada.";
const END_AUDIT =
  "O encerramento fica na auditoria com o seu e-mail e o atendimento.";
export const NOTHING_ENDED = "Nada foi encerrado.";
export const OUTCOME_NOT_RECORDED =
  "A ação foi feita, mas o registro do resultado na auditoria não foi confirmado. O pedido ficou registrado. Não repita a ação; avise a engenharia.";
export const NO_GRANTS = "Nenhuma liberação temporária em vigor.";
export const GRANT_RETRY =
  "Outra ação ao mesmo tempo mexeu nesta liberação temporária. Tente de novo.";
export const GRANT_UNKNOWN =
  "Não deu para confirmar se a liberação temporária foi dada. Releia as liberações temporárias em vigor antes de tentar de novo; repetir o mesmo pedido pelo formulário, sem mudar nada, não cria uma segunda liberação temporária.";
export const END_UNKNOWN =
  "Não deu para confirmar se a liberação temporária foi encerrada. Releia as liberações temporárias em vigor antes de tentar de novo.";
export const GRANT_REPEATED =
  "Este pedido já tinha sido feito: a liberação temporária é a mesma e nada novo foi dado.";
const GRANT_CASE_GONE = "Este atendimento não foi encontrado. Nada foi dado.";
const GRANT_NOT_ACCEPTED =
  "O atendimento não está aberto ou não é desta loja, ou o pedido não foi aceito. Nada foi mudado.";

const REFUSED_GRANT: Readonly<Record<string, string>> = {
  grant_too_long: `O prazo passa do máximo de ${MAX_HOURS / 24} dias. Nada foi dado.`,
  invalid_key:
    "Esse recurso ou limite não está no catálogo. Escolha da lista. Nada foi dado.",
  invalid_period: `O prazo não foi aceito: use horas inteiras, até ${MAX_HOURS / 24} dias. Nada foi dado.`,
  invalid_reason: `O motivo não foi aceito: use de 1 a ${MAX_REASON_LENGTH} caracteres, sem caracteres de controle. Nada foi dado.`,
  invalid_value:
    "O valor não foi aceito para este recurso ou limite. Nada foi dado.",
};

interface ListedGrant {
  expiresAt: string;
  flagValue: boolean | null;
  /** Null when the diagnostics gave none (an older Worker): the grant is listed and cannot be ended here. */
  id: string | null;
  key: string;
  limitValue: number | null;
}

/**
 * The latest send of each content, kept until that send certainly succeeds; its command ID is also the grant's ID.
 * Each send is a new object, so a success can tell whether it answers the latest one.
 */
export type SentGrantIds = Map<string, { readonly commandId: string }>;

interface Buttons {
  back: HTMLElement;
  confirm: HTMLElement;
}

function valueText(fields: GrantFields): string {
  if (typeof fields.value === "boolean") {
    return fields.value ? "ligado" : "desligado";
  }
  return String(fields.value);
}

/** The grants in force: not revoked and not past their end. The server decides again at each command. */
function listedGrants(report: OrganizationDiagnostics, now: Date) {
  const listed: ListedGrant[] = [];
  for (const grant of report.grants) {
    if (
      grant.revokedAt === null &&
      new Date(grant.expiresAt).getTime() > now.getTime()
    ) {
      listed.push({
        expiresAt: grant.expiresAt,
        flagValue: grant.flagValue,
        id: isUuid(grant.id) ? grant.id : null,
        key: grant.key,
        limitValue: grant.limitValue,
      });
    }
  }
  return listed;
}

function knownGrantRefusal(failure: ApiFailure): string | undefined {
  const { code } = failure;
  return code !== undefined && Object.hasOwn(REFUSED_GRANT, code)
    ? REFUSED_GRANT[code]
    : undefined;
}

function offersReload(failure: ApiFailure): boolean {
  return (
    failure.problem === "invalid" && knownGrantRefusal(failure) === undefined
  );
}

function refusalText(failure: ApiFailure, notFound: string): string {
  switch (failure.problem) {
    case "forbidden":
      return PROBLEM_TEXT.forbidden;
    case "not_found":
      return notFound;
    case "rate_limited":
      return limitText(failure);
    case "session":
      return PROBLEM_TEXT.session;
    case "invalid":
      return knownGrantRefusal(failure) ?? GRANT_NOT_ACCEPTED;
    case "conflict":
      return GRANT_RETRY;
    default:
      return PROBLEM_TEXT.failed;
  }
}

function isGranted(data: unknown): data is GrantedEntitlement {
  return (
    typeof data === "object" &&
    data !== null &&
    "created" in data &&
    typeof data.created === "boolean" &&
    "id" in data &&
    typeof data.id === "string" &&
    "outcomeRecorded" in data &&
    typeof data.outcomeRecorded === "boolean"
  );
}

function isEnded(data: unknown): data is EndedEntitlement {
  return (
    typeof data === "object" &&
    data !== null &&
    "revoked" in data &&
    typeof data.revoked === "boolean" &&
    "outcomeRecorded" in data &&
    typeof data.outcomeRecorded === "boolean"
  );
}

/**
 * Plano e cobrança (corte admin-v2, Parte 4; AC-P4.1 to AC-P4.4, AC-P4.6): on the screen of an open support case,
 * give the case's store a temporary entitlement and end one. Both are reviewed in two steps and send one request per
 * click. A content's `commandId` is made when it is first sent and kept in `sentIds` until its latest send certainly
 * succeeds or its grant is known to have been ended, so a repeat after a lost answer is one grant. An ended grant must be
 * forgotten: the server refuses its ID from then on. The caller owns `sentIds` because this panel is remade at every
 * read of the case. The grants in force are read when asked and once after each answer,
 * from the diagnostics (not audited); ending goes by the ID the diagnostics give, and with none there is no way to
 * end. The page checks the form's shape and length only: what a grant may be is the server's to say, and its refusal
 * is said in words.
 */
export function entitlementsView(
  tools: ScreenTools,
  item: StoreActionsCase,
  reload: () => Promise<boolean>,
  sentIds: SentGrantIds
): HTMLElement {
  const { api, context, dom, now } = tools;
  let sending = false;
  const refused = reloadNotice(dom, reload, () => sending);
  const { notice } = refused;
  const listNotice = createNotice(dom);
  const listBox = dom.el("div", { class: "grants" });
  const actionBox = dom.el("div", { class: "grant-action" });
  const grantsPath = `/api/support-cases/${encodeURIComponent(item.id)}/entitlement-grants`;
  let grants: ListedGrant[] | null = null;
  const endButtons = new Map<string, HTMLElement>();
  let reading = 0;

  const reviewFacts = (
    lines: readonly [string, Node | string][],
    effect: Node | string,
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

  const situation = dom.el(
    "p",
    { class: "hint" },
    "Liberações temporárias em vigor: ainda não lidas."
  );
  const readControl = button(
    "Ver liberações temporárias em vigor",
    true,
    () => {
      readGrants();
    }
  );
  readControl.setAttribute("class", "ghost");

  const forgetEnded = (grantId: string | null) => {
    for (const [content, { commandId }] of sentIds) {
      if (commandId === grantId) {
        sentIds.delete(content);
      }
    }
  };

  const forgetListedAsEnded = (report: OrganizationDiagnostics) => {
    for (const grant of report.grants) {
      if (grant.revokedAt !== null) {
        forgetEnded(grant.id);
      }
    }
  };

  const lockButtons = (buttons: Buttons, locked: boolean) => {
    buttons.confirm.setAttribute("aria-disabled", String(locked));
    buttons.back.setAttribute("aria-disabled", String(locked));
  };

  const renderList = () => {
    endButtons.clear();
    if (grants === null) {
      dom.fill(listBox);
      return;
    }
    if (grants.length === 0) {
      dom.fill(listBox, dom.el("p", {}, NO_GRANTS));
      return;
    }
    const rows = grants.map((grant) => {
      const { id } = grant;
      const end =
        id === null
          ? "Sem como encerrar por aqui"
          : button("Encerrar liberação temporária", true, () => {
              notice.clear();
              reviewEnd(grant, id);
            });
      if (typeof end !== "string" && id !== null) {
        endButtons.set(id, end);
      }
      if (typeof end !== "string") {
        end.setAttribute(
          "aria-label",
          `Encerrar liberação temporária de ${entitlementText(grant.key)}`
        );
      }
      return [
        entitlementText(grant.key),
        grantValueText(grant.limitValue, grant.flagValue),
        brasiliaMomentText(grant.expiresAt),
        end,
      ];
    });
    const canEnd = grants.some((grant) => grant.id !== null);
    dom.fill(
      listBox,
      ...(canEnd ? [effectLine(dom, "grantEnd")] : []),
      table(
        dom,
        "Liberações temporárias em vigor",
        ["Recurso ou limite", "Valor", "Acaba em", "Ação"],
        rows
      )
    );
  };

  const readGrants = async (focusResult = false): Promise<void> => {
    reading += 1;
    const mine = reading;
    listNotice.status("Lendo as liberações temporárias em vigor…");
    const answer = await api.get<OrganizationDiagnostics>(
      `/api/organizations/${encodeURIComponent(item.organizationId)}/diagnostics`
    );
    if (mine !== reading) {
      return;
    }
    const read = answer.ok ? answer.data : undefined;
    if (
      !answer.ok ||
      read?.organization?.id !== item.organizationId ||
      !Array.isArray(read.grants)
    ) {
      grants = null;
      situation.textContent = "Liberações temporárias em vigor: não lidas.";
      renderList();
      listNotice.alert(
        answer.ok
          ? PROBLEM_TEXT.failed
          : PROBLEM_TEXT[
              answer.problem === "invalid" ? "failed" : answer.problem
            ]
      );
      return;
    }
    forgetListedAsEnded(read);
    grants = listedGrants(read, now());
    readControl.textContent = "Atualizar liberações temporárias";
    renderList();
    situation.textContent = `Liberações temporárias lidas às ${brasiliaTime(now())}: ${grants.length === 0 ? "nenhuma em vigor" : `${grants.length} em vigor`}.`;
    const readText = `Liberações temporárias lidas às ${brasiliaTime(now())}.`;
    if (focusResult) {
      listNotice.success(readText);
    } else {
      listNotice.status(readText);
    }
  };

  const afterWrite = async (said: string, outcomeRecorded: boolean) => {
    start();
    if (outcomeRecorded) {
      notice.success(said);
    } else {
      notice.alert(OUTCOME_NOT_RECORDED);
    }
    if (tools.can("organization:diagnose")) {
      await readGrants();
    }
  };

  const sendEnd = async (grantId: string, buttons: Buttons) => {
    sending = true;
    lockButtons(buttons, true);
    notice.status("Encerrando a liberação temporária…");
    const answer = await api.delete<unknown>(
      `${grantsPath}/${encodeURIComponent(grantId)}`
    );
    sending = false;
    if (answer.ok && isEnded(answer.data)) {
      forgetEnded(grantId);
      if (answer.data.revoked) {
        await afterWrite(
          `Liberação temporária encerrada às ${brasiliaTime(now())}.`,
          answer.data.outcomeRecorded
        );
        return;
      }
    } else if (answer.ok || writeMayHaveHappened(answer)) {
      lockButtons(buttons, false);
      notice.alert(END_UNKNOWN);
      dom.fill(
        actionBox,
        button("Reler as liberações temporárias", true, () => {
          start();
          readGrants(true);
        })
      );
      return;
    } else if (answer.problem !== "not_found") {
      lockButtons(buttons, false);
      const text = refusalText(answer, NOTHING_ENDED);
      if (offersReload(answer)) {
        refused.offer(text);
      } else {
        notice.alert(text);
      }
      return;
    }
    start();
    notice.alert(NOTHING_ENDED);
    await readGrants();
  };

  function reviewEnd(grant: ListedGrant, grantId: string) {
    const heading = dom.el(
      "h4",
      { id: "concessao-revisao", tabindex: "-1" },
      "Revise antes de encerrar"
    );
    const confirm = dom.el(
      "button",
      { type: "button" },
      "Confirmar encerramento da liberação temporária"
    );
    const back = button("Voltar", true, () => {
      start();
      (endButtons.get(grantId) ?? actionBox.querySelector("button"))?.focus();
    });
    confirm.addEventListener("click", () => {
      if (!sending) {
        sendEnd(grantId, { back, confirm });
      }
    });
    dom.fill(
      actionBox,
      heading,
      reviewFacts(
        [
          [
            "Liberação temporária",
            `${entitlementText(grant.key)} = ${grantValueText(grant.limitValue, grant.flagValue)}, até ${brasiliaMomentText(grant.expiresAt)}`,
          ],
        ],
        `A loja volta ao que o plano dá para ${entitlementText(grant.key)}.`,
        END_UNDO,
        END_AUDIT
      ),
      dom.el("div", { class: "button-row" }, confirm, back)
    );
    heading.focus();
  }

  const sendGrant = async (fields: GrantFields, buttons: Buttons) => {
    // the same ID only for the same content: another one under it would be refused as a different grant
    const fingerprint = fingerprintOf(fields);
    const commandId =
      sentIds.get(fingerprint)?.commandId ?? crypto.randomUUID();
    const sent = { commandId };
    sentIds.set(fingerprint, sent);
    sending = true;
    lockButtons(buttons, true);
    notice.status("Dando a liberação temporária…");
    const answer = await api.post<unknown>(grantsPath, {
      commandId,
      hours: fields.hours,
      key: fields.key,
      reason: fields.reason,
      value: fields.value,
    });
    sending = false;
    if (answer.ok && isGranted(answer.data)) {
      // an older panel's late success keeps the ID: the newer send of this content may end without a certain answer
      if (sentIds.get(fingerprint) === sent) {
        sentIds.delete(fingerprint);
      }
      await afterWrite(
        answer.data.created
          ? `Liberação temporária dada às ${brasiliaTime(now())}. A data em que acaba é a da lista.`
          : GRANT_REPEATED,
        answer.data.outcomeRecorded
      );
      return;
    }
    lockButtons(buttons, false);
    if (answer.ok || writeMayHaveHappened(answer)) {
      notice.alert(GRANT_UNKNOWN);
      dom.fill(
        actionBox,
        dom.el(
          "div",
          { class: "button-row" },
          button("Reler as liberações temporárias", true, () => {
            readGrants();
          }),
          button("Voltar ao formulário", true, () => {
            openForm(fields);
          })
        )
      );
    } else if (answer.problem === "invalid") {
      notice.clear();
      openForm(
        fields,
        refusalText(answer, GRANT_CASE_GONE),
        offersReload(answer)
      );
    } else {
      notice.alert(refusalText(answer, GRANT_CASE_GONE));
    }
  };

  function reviewGrant(fields: GrantFields) {
    const heading = dom.el(
      "h4",
      { id: "concessao-revisao", tabindex: "-1" },
      "Revise antes de dar a liberação temporária"
    );
    const confirm = dom.el(
      "button",
      { type: "button" },
      "Confirmar liberação temporária"
    );
    const back = button("Voltar", true, () => openForm(fields));
    confirm.addEventListener("click", () => {
      if (!sending) {
        sendGrant(fields, { back, confirm });
      }
    });
    const estimate = brasiliaMomentText(
      new Date(now().getTime() + fields.hours * HOUR_MS).toISOString()
    );
    dom.fill(
      actionBox,
      heading,
      reviewFacts(
        [["Motivo", dom.el("bdi", {}, fields.reason)]],
        `A loja passa a ter ${entitlementText(fields.key)} = ${valueText(fields)} ${hoursText(fields.hours)} (até cerca de ${estimate}), sem mudar a cobrança. ${GRANT_RAISES}`,
        GRANT_UNDO,
        GRANT_AUDIT
      ),
      dom.el(
        "p",
        { class: "hint" },
        `${GRANT_EXPIRES} O prazo conta da confirmação; a data certa aparece na lista.`
      ),
      dom.el("div", { class: "button-row" }, confirm, back)
    );
    heading.focus();
  }

  function openForm(
    prefill: GrantFields | null = null,
    refusal = "",
    withReload = false
  ) {
    const form = grantForm(dom, context, {
      onCancel: () => {
        start();
        actionBox.querySelector("button")?.focus();
      },
      onReview: reviewGrant,
      prefill,
      refusal,
      refusalAction: withReload
        ? buttonRow(
            dom,
            reloadButton(dom, reload, () => sending)
          )
        : null,
    });
    dom.fill(actionBox, form.element);
    form.focus();
  }

  function start() {
    dom.fill(
      actionBox,
      buttonRow(
        dom,
        button("Dar uma liberação temporária", false, () => {
          notice.clear();
          openForm();
        })
      )
    );
  }

  start();
  const mayDiagnose = tools.can("organization:diagnose");
  return dom.el(
    "section",
    { "aria-labelledby": "plano-titulo", class: "action-panel" },
    dom.el("h3", { id: "plano-titulo" }, "Dar plano ou limite temporário"),
    mayDiagnose
      ? situation
      : dom.el(
          "p",
          { class: "hint" },
          "Para ver e encerrar liberações temporárias é preciso poder ver a situação da loja."
        ),
    effectLine(dom, "grantGive"),
    actionBox,
    recordLine(dom, GRANT_AUDIT),
    refused.element,
    mayDiagnose
      ? dom.el(
          "div",
          { class: "grants-area" },
          dom.el("h4", {}, "Liberações temporárias em vigor"),
          readControl,
          listNotice.element,
          listBox
        )
      : null
  );
}
