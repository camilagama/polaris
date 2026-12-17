import { type ApiFailure, NOT_FIXED_BY_READING, PROBLEM_TEXT } from "../api";
import type { ScreenTools } from "../app";
import { facts, tableRow } from "../blocks";
import { labelName } from "../dom";
import { focusAdded } from "../focus-added";
import {
  brasiliaMomentText,
  brasiliaTime,
  deadEventStateText,
  incidentCauseText,
  incidentKindText,
  minutesText,
} from "../format";
import { createNotice } from "../notice";
import type {
  DeadEventSummary,
  OperationalIncidentDetail,
  RetryAnswer,
  RetryResult,
} from "../types";
import { isUuid } from "../uuid";

const PAGE_SIZE = "25";
const REFERENCE_SHOWN = 200;

export const FOREVER_TEXT =
  "O total conta desde a primeira falha e só cresce: acompanhe os eventos a reenviar.";
export const RETRY_EFFECT =
  "O evento volta para a fila e será enviado no próximo ciclo (até uma hora). Reenviar de novo é seguro. Fica na auditoria.";
export const NO_EVENTS = "Nenhum evento sem entrega nesta falha de envio.";
export const INCIDENT_NOT_FOUND = "Esta falha de envio não foi encontrada.";
export const RETRY_UNKNOWN =
  "Não deu para confirmar se o evento foi reenviado. Releia os eventos para ver o estado antes de tentar de novo.";

const HEADERS = [
  "Evento",
  "Tipo",
  "Estado",
  "Vezes que falhou",
  "Primeira",
  "Última",
  "Reenvios",
  "Ação",
] as const;

const RESULTS: ReadonlySet<string> = new Set<RetryResult>([
  "already_pending",
  "busy",
  "event_gone",
  "retried",
  "unknown_item",
]);

function isResult(value: unknown): value is RetryResult {
  return typeof value === "string" && RESULTS.has(value);
}

const STALE_LIST =
  " Não foi possível reler a lista: o estado desta linha pode estar desatualizado.";

function resultText(
  result: RetryResult,
  at: string,
  listUpdated: boolean
): string {
  switch (result) {
    case "retried":
      return `Reenviado às ${at}. O evento sai no próximo ciclo (até uma hora).${listUpdated ? "" : STALE_LIST}`;
    case "already_pending":
      return `Este evento já estava na fila. Nada foi mudado; ele sai no próximo ciclo (até uma hora).${listUpdated ? "" : STALE_LIST}`;
    case "busy":
      return "Este evento está sendo processado agora. Nada foi mudado. Tente de novo mais tarde.";
    case "event_gone":
      return "Este evento não existe mais e não pode ser reenviado. Nada foi mudado.";
    case "unknown_item":
      return listUpdated
        ? "Este evento não foi encontrado nesta falha de envio. Nada foi mudado. A lista foi atualizada."
        : "Este evento não foi encontrado nesta falha de envio. Nada foi mudado.";
    default: {
      const unreachable: never = result;
      return unreachable;
    }
  }
}

function setHidden(element: HTMLElement, hidden: boolean) {
  if (hidden) {
    element.setAttribute("hidden", "");
  } else {
    element.removeAttribute("hidden");
  }
}

function countText(count: number, more: boolean): string {
  if (count === 0) {
    return NO_EVENTS;
  }
  const found = count === 1 ? "1 evento." : `${count} eventos.`;
  return more ? `${found} Há mais: use Carregar mais.` : found;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isDetail(data: unknown): data is OperationalIncidentDetail {
  if (!(isObject(data) && Array.isArray(data.events))) {
    return false;
  }
  const { incident } = data;
  return (
    isObject(incident) &&
    typeof incident.kind === "string" &&
    typeof incident.cause === "string" &&
    typeof incident.subject === "string" &&
    data.events.every(
      (event) =>
        isObject(event) &&
        typeof event.eventId === "string" &&
        typeof event.eventType === "string"
    )
  );
}

function readFailureText(failure: ApiFailure): string {
  return failure.problem === "network"
    ? PROBLEM_TEXT.network
    : failureText(failure);
}

function failureText(failure: ApiFailure): string {
  switch (failure.problem) {
    case "network":
      return RETRY_UNKNOWN;
    case "rate_limited":
      return failure.retryAfterSeconds === undefined
        ? PROBLEM_TEXT.rate_limited
        : `Limite de consultas por hora atingido. Tente de novo em ${minutesText(failure.retryAfterSeconds)}.`;
    case "invalid":
    case "not_found":
      return PROBLEM_TEXT.failed;
    default:
      return PROBLEM_TEXT[failure.problem];
  }
}

export function incidentView(tools: ScreenTools): HTMLElement {
  const { api, can, context, dom, now } = tools;
  const canRetry = can("operational_incident:retry");
  const headers = canRetry ? HEADERS : HEADERS.slice(0, -1);
  const notice = createNotice(dom);
  const incidentId = context.id;
  const head = dom.el("div", { class: "incident" });
  const rows = dom.el("tbody");
  const table = dom.el(
    "table",
    { class: "grid incidents", hidden: "" },
    dom.el(
      "caption",
      { class: "sr-only" },
      "Eventos sem entrega da falha de envio"
    ),
    dom.el(
      "thead",
      {},
      dom.el(
        "tr",
        {},
        ...headers.map((header) => dom.el("th", { scope: "col" }, header))
      )
    ),
    rows
  );
  const moreButton = dom.el(
    "button",
    { class: "secondary", hidden: "", type: "button" },
    "Carregar mais"
  );
  const rereadButton = dom.el(
    "button",
    { class: "secondary", hidden: "", type: "button" },
    "Reler os eventos"
  );
  const effect = dom.el(
    "p",
    { class: "hint", hidden: "", id: "reenviar-efeito" },
    RETRY_EFFECT
  );

  const lines = new Map<string, HTMLElement>();
  const said = new Map<string, string>();
  const senders = new Map<string, HTMLElement>();
  let next: string | null = null;
  let shown = 0;
  let busy = false;

  const setBusy = (on: boolean) => {
    busy = on;
    for (const button of [moreButton, rereadButton, ...senders.values()]) {
      button.setAttribute("aria-disabled", String(on));
    }
  };

  const say = (eventId: string, text: string) => {
    said.set(eventId, text);
    const line = lines.get(eventId);
    if (line !== undefined) {
      line.textContent = text;
    }
  };

  const offerRereadFor = (problem: ApiFailure["problem"]) => {
    if (problem === "network") {
      setHidden(rereadButton, false);
    } else if (NOT_FIXED_BY_READING.has(problem)) {
      setHidden(rereadButton, true);
    }
  };

  const retry = async (eventId: string) => {
    if (busy || incidentId === null) {
      return;
    }
    setBusy(true);
    say(eventId, "Reenviando…");
    const sender = senders.get(eventId);
    if (sender !== undefined) {
      sender.textContent = "Reenviando…";
    }
    const answer = await api.post<RetryAnswer>(
      `/api/operational-incidents/${incidentId}/events/${eventId}/retry`,
      {},
      [404, 409]
    );
    const result = answer.ok ? answer.data?.result : undefined;
    if (sender !== undefined) {
      sender.textContent = "Reenviar";
    }
    if (!isResult(result)) {
      setBusy(false);
      say(eventId, "");
      if (!answer.ok && answer.problem !== "forbidden") {
        offerRereadFor(answer.problem);
      }
      notice.alert(answer.ok ? PROBLEM_TEXT.failed : failureText(answer));
      return;
    }
    await settle(eventId, result);
  };

  const settle = async (eventId: string, result: RetryResult) => {
    const at = brasiliaTime(now());
    say(eventId, resultText(result, at, true));
    let reread: boolean;
    try {
      reread = await load(null);
    } finally {
      setBusy(false);
    }
    if (!reread) {
      const line = lines.get(eventId);
      if (line !== undefined) {
        line.textContent = resultText(result, at, false);
      }
      return;
    }
    const current = lines.get(eventId);
    if (current === undefined) {
      notice.success(said.get(eventId) ?? "");
    } else {
      current.focus();
    }
  };

  const action = (item: DeadEventSummary) => {
    const line = dom.el("p", {
      class: "status",
      role: "status",
      tabindex: "-1",
    });
    const previous = said.get(item.eventId);
    if (previous !== undefined) {
      line.textContent = previous;
    }
    if (!isUuid(item.eventId)) {
      return dom.el("div", {}, "—", line);
    }
    const button = dom.el(
      "button",
      {
        "aria-describedby": "reenviar-efeito",
        "aria-disabled": String(busy),
        class: "secondary",
        type: "button",
      },
      "Reenviar"
    );
    button.setAttribute("aria-label", `Reenviar o evento ${item.eventId}`);
    button.addEventListener("click", () => {
      retry(item.eventId);
    });
    senders.set(item.eventId, button);
    lines.set(item.eventId, line);
    return dom.el("div", {}, button, line);
  };

  const row = (item: DeadEventSummary) => {
    const cells = [
      dom.el("code", {}, labelName(item.eventId, 40)),
      dom.el("code", {}, labelName(item.eventType, 80)),
      deadEventStateText(item.state),
      String(item.occurrences),
      brasiliaMomentText(item.firstSeenAt),
      brasiliaMomentText(item.lastSeenAt),
      item.retryCount === 0
        ? "Nenhum"
        : `${item.retryCount}, o último em ${brasiliaMomentText(item.retriedAt)}`,
    ];
    return tableRow(dom, headers, canRetry ? [...cells, action(item)] : cells);
  };

  const showHead = (incident: OperationalIncidentDetail["incident"]) => {
    const reference = incident.lastReference;
    dom.fill(
      head,
      facts(dom, [
        ["Tipo", incidentKindText(incident.kind)],
        ["Causa", incidentCauseText(incident.cause)],
        ["Assunto", dom.el("code", {}, labelName(incident.subject, 80))],
        ["Vezes que falhou", String(incident.occurrenceCount)],
        ["Primeira", brasiliaMomentText(incident.firstSeenAt)],
        ["Última", brasiliaMomentText(incident.lastSeenAt)],
        [
          "Referência",
          reference === null
            ? "—"
            : dom.el("code", {}, labelName(reference, REFERENCE_SHOWN)),
        ],
      ]),
      dom.el("p", { class: "hint" }, FOREVER_TEXT)
    );
  };

  const readFailed = (
    after: string | null,
    answer: { ok: true } | ApiFailure
  ) => {
    const gone = !answer.ok && answer.problem === "not_found";
    const unfixable = !answer.ok && NOT_FIXED_BY_READING.has(answer.problem);
    if (after === null || unfixable) {
      setHidden(rereadButton, unfixable);
    }
    if (gone) {
      notice.alert(INCIDENT_NOT_FOUND);
    } else {
      notice.alert(answer.ok ? PROBLEM_TEXT.failed : readFailureText(answer));
    }
  };

  async function load(after: string | null): Promise<boolean> {
    if (incidentId === null) {
      return false;
    }
    const parameters = new URLSearchParams({ limit: PAGE_SIZE });
    if (after !== null) {
      parameters.set("after", after);
    }
    const wasBusy = busy;
    setBusy(true);
    notice.status("Buscando eventos…");
    const answer = await api.get<OperationalIncidentDetail>(
      `/api/operational-incidents/${incidentId}?${parameters.toString()}`
    );
    setBusy(wasBusy);
    if (!(answer.ok && isDetail(answer.data))) {
      readFailed(after, answer);
      return false;
    }
    if (after === null) {
      setHidden(rereadButton, true);
      rows.replaceChildren();
      lines.clear();
      senders.clear();
      shown = 0;
    }
    showHead(answer.data.incident);
    const added = answer.data.events.map(row);
    rows.append(...added);
    shown += added.length;
    next = typeof answer.data.next === "string" ? answer.data.next : null;
    setHidden(table, shown === 0);
    setHidden(effect, shown === 0 || !canRetry);
    setHidden(moreButton, next === null);
    const count = countText(shown, next !== null);
    if (after === null) {
      notice.status(count);
    } else {
      focusAdded({ added, moreButton, notice, text: count });
    }
    return true;
  }

  moreButton.addEventListener("click", () => {
    if (!busy && next !== null) {
      load(next);
    }
  });

  rereadButton.addEventListener("click", async () => {
    if (busy) {
      return;
    }
    if (await load(null)) {
      notice.success(countText(shown, next !== null));
    }
  });

  if (incidentId === null) {
    notice.alert(INCIDENT_NOT_FOUND);
  } else {
    load(null);
  }
  return dom.el(
    "section",
    { "aria-labelledby": "incidente-titulo", class: "area" },
    dom.el("h2", { id: "incidente-titulo" }, "Falha de envio"),
    head,
    notice.element,
    rereadButton,
    dom.el("h3", {}, "Eventos sem entrega"),
    effect,
    dom.el("div", { class: "results" }, table),
    moreButton
  );
}
