/**
 * What the page says of each code the server returns, in Portuguese and without jargon ("loja", never
 * "organização"). A code the page does not know is shown as itself after "desconhecido", never as a known one:
 * a new billing state is not Free (AC-5).
 */

const DAY = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "America/Sao_Paulo",
  year: "numeric",
});

/** A moment the server gave, as dd/mm/aaaa in Brasília; "—" when there is none or it is not a date. */
export function brasiliaDay(moment: string | null): string {
  if (moment === null) {
    return "—";
  }
  const date = new Date(moment);
  return Number.isNaN(date.getTime()) ? "—" : DAY.format(date);
}

const CALENDAR_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A calendar day the server named (`AAAA-MM-DD`) as dd/mm/aaaa; "—" when it is none or not a day. */
export function calendarDayText(day: string | null): string {
  const match = day === null ? null : CALENDAR_DAY.exec(day);
  return match === null ? "—" : `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * The last day an access that ends at `instant` covers, as dd/mm/aaaa in Brasília: the end is the first instant after
 * that day, the same rule the owner's own screen shows its dates by.
 */
export function lastDayText(instant: string | null): string {
  if (instant === null) {
    return "—";
  }
  const end = Date.parse(instant);
  return Number.isNaN(end) ? "—" : brasiliaDay(new Date(end - 1).toISOString());
}

const MOMENT = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
  month: "2-digit",
  timeZone: "America/Sao_Paulo",
  year: "numeric",
});

/** A moment as dd/mm/aaaa HH:mm in Brasília (24 h; midnight is 00:00, never 24:00). */
export function brasiliaMoment(moment: Date): string {
  const parts = MOMENT.formatToParts(moment);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("day")}/${part("month")}/${part("year")} ${part("hour")}:${part("minute")}`;
}

const BILLING_STATES: Readonly<Record<string, string>> = {
  active: "Pro ativo",
  free: "Free",
  free_over_limit: "Free acima do limite",
  grace: "Pro em carência",
  trial_setup: "Free, com o teste do Pro em preparação",
  trialing: "Pro em teste",
};

/** The subscription's state; a store without a billing record is on Free (the server's own default). */
export function billingStateText(state: string | null): string {
  if (state === null) {
    return "Free (sem registro de cobrança)";
  }
  return BILLING_STATES[state] ?? `estado desconhecido: ${state}`;
}

const PLANS: Readonly<Record<string, string>> = { free: "Free", pro: "Pro" };

export function planText(plan: string): string {
  return PLANS[plan] ?? `plano desconhecido: ${plan}`;
}

const STORE_STATUSES: Readonly<Record<string, string>> = {
  active: "Ativa",
  closed: "Encerrada",
  suspended: "Suspensa",
};

export function storeStatusText(status: string): string {
  return STORE_STATUSES[status] ?? `situação desconhecida: ${status}`;
}

const CYCLES: Readonly<Record<number, string>> = {
  1: "Mensal",
  6: "Semestral",
  12: "Anual",
};

export function cycleText(months: number | null): string {
  if (months === null) {
    return "—";
  }
  return CYCLES[months] ?? `${months} meses`;
}

const PROVIDERS: Readonly<Record<string, string>> = {
  asaas: "Cartão (Asaas)",
  woovi: "Pix Automático (Woovi)",
};

export function paymentText(provider: string | null): string {
  if (provider === null) {
    return "—";
  }
  return PROVIDERS[provider] ?? `forma desconhecida: ${provider}`;
}

const REVOKED: Readonly<Record<string, string>> = {
  chargeback: "Pagamento contestado (chargeback)",
  refund: "Pagamento reembolsado",
  won: "Contestação ganha",
};

export function revokedText(reason: string | null): string {
  if (reason === null) {
    return "—";
  }
  return REVOKED[reason] ?? `motivo desconhecido: ${reason}`;
}

const QUOTAS: Readonly<Record<string, string>> = {
  "goals.active.max": "Metas ativas",
  "images.active.max": "Imagens",
  "images.per_product.max": "Imagens no produto com mais imagens",
  "variants.active.max": "Variantes ativas",
};

export function quotaText(key: string): string {
  return QUOTAS[key] ?? `cota desconhecida: ${key}`;
}

const QUOTA_STATUSES: Readonly<Record<string, string>> = {
  at_limit: "No limite",
  ok: "Dentro do limite",
  over: "Acima do limite",
};

export function quotaStatusText(status: string): string {
  return QUOTA_STATUSES[status] ?? `situação desconhecida: ${status}`;
}

const ENTITLEMENTS: Readonly<Record<string, string>> = {
  ...QUOTAS,
  "offline.write": "Venda offline",
  public_catalog: "Catálogo público",
};

export function entitlementText(key: string): string {
  return ENTITLEMENTS[key] ?? `recurso desconhecido: ${key}`;
}

const ATTENTION: Readonly<Record<string, string>> = {
  billing_events_failed: "Há eventos de cobrança com falha.",
  billing_events_stuck: "Há eventos de cobrança parados há mais de 1 hora.",
  billing_state_unknown: "O estado da assinatura é desconhecido.",
  grant_ending_soon: "Uma liberação temporária acaba nos próximos 7 dias.",
  organization_not_active: "A loja não está ativa.",
  over_free_limit: "A loja passou dos limites do Free.",
  sync_rejections: "Houve sincronizações recusadas nos últimos 7 dias.",
};

export function attentionText(code: string): string {
  return ATTENTION[code] ?? `Aviso desconhecido: ${code}`;
}

/** A grant's value: a number for a limit, yes or no for a flag. */
export function grantValueText(
  limitValue: number | null,
  flagValue: boolean | null
): string {
  if (limitValue !== null) {
    return String(limitValue);
  }
  if (flagValue === null) {
    return "—";
  }
  return flagValue ? "Ligado" : "Desligado";
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A calendar day the server wrote as `aaaa-mm-dd` (a week's start), as dd/mm/aaaa: a day, not a moment, so no zone. */
function isoDayText(day: string): string {
  const match = ISO_DAY.exec(day);
  return match === null ? "—" : `${match[3]}/${match[2]}/${match[1]}`;
}

export function weekText(week: {
  inProgress: boolean;
  weekStart: string;
}): string {
  const start = `semana de ${isoDayText(week.weekStart)}`;
  return week.inProgress ? `${start} (em andamento)` : start;
}

const FUNNEL_REASONS: Readonly<Record<string, string>> = {
  activation_window_open: "não disponível (o prazo ainda corre)",
  not_frozen: "não disponível (semana não registrada; o número não virá)",
  suppressed: "não disponível (grupo pequeno)",
  week_not_closed: "não disponível (semana em andamento)",
};

/** Why the funnel has no number here, always with "não disponível": never a 0 nor an empty cell (AC-8). */
function funnelReasonText(reason: string | null): string {
  if (reason === null) {
    return "não disponível";
  }
  return (
    FUNNEL_REASONS[reason] ?? `não disponível (motivo desconhecido: ${reason})`
  );
}

export function moreToLoadText(found: string, more: boolean): string {
  return more ? `${found} Há mais: use Carregar mais.` : found;
}

export function caseCountText(
  count: number,
  more: boolean,
  empty: string
): string {
  if (count === 0) {
    return empty;
  }
  const found = count === 1 ? "1 atendimento." : `${count} atendimentos.`;
  return moreToLoadText(found, more);
}

export function funnelCountText(cell: {
  reason: string | null;
  value: number | null;
}): string {
  return cell.value === null
    ? funnelReasonText(cell.reason)
    : String(cell.value);
}

const PERCENT = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/** A share the server computed, as it sent it (one decimal, comma): the page does no arithmetic of its own. */
function funnelPercentText(cell: {
  reason: string | null;
  value: number | null;
}): string {
  return cell.value === null
    ? funnelReasonText(cell.reason)
    : `${PERCENT.format(cell.value)}%`;
}

/** A count with its share next to it, as two facts of the server. */
export function funnelCountAndShare(
  count: { reason: string | null; value: number | null },
  share: { reason: string | null; value: number | null }
): string {
  return count.value === null
    ? funnelReasonText(count.reason)
    : `${count.value} (${funnelPercentText(share)})`;
}

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;
const LEADING_ZEROS = /^0+(?=\d)/;
const THOUSANDS = /\B(?=(\d{3})+$)/g;

/**
 * An amount the server wrote as a decimal text (`49.9`, `1234.5000`), as R$ with a comma and a dot per thousand,
 * read as text: no float ever holds it and nothing is rounded; a digit past the cents that is not 0 stays shown
 * (docs/business-rules/money.md).
 */
export function moneyText(amount: string | null): string {
  if (amount === null) {
    return "—";
  }
  const match = DECIMAL.exec(amount);
  if (match === null) {
    return `valor desconhecido: ${amount}`;
  }
  const whole = (match[1] ?? "0").replace(LEADING_ZEROS, "");
  let cents = (match[2] ?? "").padEnd(2, "0");
  while (cents.length > 2 && cents.endsWith("0")) {
    cents = cents.slice(0, -1);
  }
  return `R$ ${whole.replace(THOUSANDS, ".")},${cents}`;
}

const METHODS: Readonly<Record<string, string>> = {
  card: "Cartão",
  pix_automatic: "Pix Automático",
};

export function methodText(method: string | null): string {
  if (method === null) {
    return "—";
  }
  return METHODS[method] ?? `forma desconhecida: ${method}`;
}

const CASE_KINDS: Readonly<Record<string, string>> = {
  privacy: "Privacidade",
  support: "Suporte",
};

export function caseKindText(kind: string): string {
  return CASE_KINDS[kind] ?? `tipo desconhecido: ${kind}`;
}

/** The most open cases of one store a screen asks for; the server's page holds at most 50. */
export const CASES_PAGE = "50";

/**
 * The sentence about a store's open support cases. `count` is of the rows on screen. The server is asked for support
 * cases only; a data request that came all the same leaves the page after it was cut, so with `more` there the page may
 * hold fewer support cases than its size, or none.
 */
export function openCasesText(
  count: number,
  more: boolean,
  { nextStep, none }: { nextStep: string; none: string }
): string {
  if (count === 0) {
    return more
      ? `Só há pedidos de dados entre os ${CASES_PAGE} atendimentos abertos mais recentes desta loja. ${nextStep}`
      : none;
  }
  if (count === 1) {
    const found = "1 atendimento aberto.";
    return more ? `${found} Mostrando o mais recente.` : found;
  }
  const found = `${count} atendimentos abertos.`;
  return more ? `${found} Mostrando os ${count} mais recentes.` : found;
}

/** The wait the server gave, in whole minutes rounded up (a wait of 61 seconds is 2 minutes, never 1). */
export function minutesText(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes === 1 ? "1 minuto" : `${minutes} minutos`;
}

/** A moment the server gave, as dd/mm/aaaa HH:mm in Brasília; "—" when there is none or it is not a date. */
export function brasiliaMomentText(moment: string | null): string {
  if (moment === null) {
    return "—";
  }
  const date = new Date(moment);
  return Number.isNaN(date.getTime()) ? "—" : brasiliaMoment(date);
}

const CASE_STATES: Readonly<Record<string, string>> = {
  closed: "Fechado",
  open: "Aberto",
};

export function caseStatusText(status: string): string {
  return CASE_STATES[status] ?? `estado desconhecido: ${status}`;
}

/** The events a support or privacy case's audit names (`admin_record_audit`), in words; the detail of an event is not shown. */
const AUDIT_EVENTS: Readonly<Record<string, string>> = {
  "billing.entitlement_grant_requested": "Liberação temporária de plano pedida",
  "billing.entitlement_granted": "Liberação temporária de plano dada",
  "billing.entitlement_revoke_requested":
    "Encerramento de liberação temporária pedido",
  "billing.entitlement_revoked": "Liberação temporária de plano encerrada",
  "billing.refund_window_read": "Janela de reembolso consultada",
  "organization.legal_hold_placed": "Trava legal posta",
  "organization.legal_hold_released": "Trava legal liberada",
  "organization.legal_hold_reviewed": "Data de revisão da trava legal mudada",
  "organization.purge_cancelled": "Agendamento do apagamento cancelado",
  "organization.purge_completed": "Apagamento da loja concluído",
  "organization.purge_scheduled": "Apagamento da loja agendado",
  "organization.reactivated": "Loja reativada",
  "organization.suspended": "Loja suspensa",
  "pii.revealed": "Dado pessoal revelado (o campo, não o valor)",
  "privacy_case.action_recorded": "Ação registrada",
  "privacy_case.stage_recorded": "Etapa registrada",
  "support_case.closed": "Atendimento fechado",
  "support_case.opened": "Atendimento aberto",
  "tenant_access.granted": "Acesso temporário liberado",
  "tenant_access.revoked": "Acesso temporário encerrado",
};

export function auditEventText(eventType: string): string {
  return AUDIT_EVENTS[eventType] ?? "Outra ação registrada";
}

const TIME = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

export function brasiliaTime(moment: Date): string {
  return TIME.format(moment);
}

const INCIDENT_KINDS: Readonly<Record<string, string>> = {
  billing_amount_mismatch: "Valor da cobrança em vigor",
  billing_reference_mismatch: "Referência da cobrança",
  billing_refund_pending: "Reembolso pendente",
  outbox_attempts_exhausted: "Envio da caixa de saída",
  queue_dead_letter: "Fila de mensagens",
};

export function incidentKindText(kind: string): string {
  return INCIDENT_KINDS[kind] ?? `tipo desconhecido: ${kind}`;
}

const INCIDENT_CAUSES: Readonly<Record<string, string>> = {
  amount_mismatch: "Valor registrado diferente do provedor",
  attempts_exhausted: "Tentativas esgotadas",
  invalid_envelope: "Mensagem inválida",
  reference_mismatch: "Referência diferente da assinatura",
  reference_unresolved: "Assinatura não encontrada",
  refund_not_completed: "Reembolso não concluído",
  refund_rearm_exhausted: "Cancelamento da renovação não confirmado",
  retries_exhausted: "Tentativas esgotadas",
  unknown_type: "Tipo de mensagem desconhecido",
  wrong_queue: "Mensagem na fila errada",
};

export function incidentCauseText(cause: string): string {
  return INCIDENT_CAUSES[cause] ?? `causa desconhecida: ${cause}`;
}

const DEAD_EVENT_STATES: Readonly<Record<string, string>> = {
  dead: "Morto, a reenviar",
  retried: "Já reenviado",
};

export function deadEventStateText(state: string): string {
  return DEAD_EVENT_STATES[state] ?? `estado desconhecido: ${state}`;
}

const momentSecondsFormat = (timeZone: string) =>
  new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "2-digit",
    second: "2-digit",
    timeZone,
    year: "numeric",
  });
const BRASILIA_SECONDS = momentSecondsFormat("America/Sao_Paulo");
const UTC_SECONDS = momentSecondsFormat("UTC");

function secondsText(format: Intl.DateTimeFormat, moment: string): string {
  const date = new Date(moment);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const parts = format.formatToParts(date);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("day")}/${part("month")}/${part("year")} ${part("hour")}:${part("minute")}:${part("second")}`;
}

/** A moment as dd/mm/aaaa HH:mm:ss in Brasília: an access is told to the second, as the court asks for it. */
export function brasiliaSecondsText(moment: string): string {
  return secondsText(BRASILIA_SECONDS, moment);
}

/** The same moment in UTC, the zone the database clock writes (ADR 0092, R6). */
export function utcSecondsText(moment: string): string {
  return secondsText(UTC_SECONDS, moment);
}

const ACCESS_EVENTS: Readonly<Record<string, string>> = {
  login_failed: "Entrada recusada",
  login_succeeded: "Entrada",
  logout: "Saída",
  session_refreshed: "Sessão renovada",
};

export function accessEventText(event: string): string {
  return ACCESS_EVENTS[event] ?? `evento desconhecido: ${event}`;
}
