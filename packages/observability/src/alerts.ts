/**
 * Operational alert signals (plan PR119, ADR 0095): what to watch, in which
 * event, over what window, at which threshold, how bad it is, whether it wakes
 * someone and where the procedure is. It is a registry of definitions, not an
 * alert: nothing here creates a rule in a service. When there is an
 * environment, whoever runs the alerts (ADR 0095) reads this list; a test
 * checks that every event named here is emitted by the code, so a signal never
 * points to an event that does not exist.
 *
 * Event and field names follow the canonical schema (ADR 0091, `fields.ts`);
 * the events carry no personal data (ADR 0089, redaction policy).
 */

export const alertSeverities = ["critical", "warning"] as const;

export type AlertSeverity = (typeof alertSeverities)[number];

/**
 * - `wake`: reaches a person at once (e-mail), day or night.
 * - `report`: only shows in the daily report; someone reads it the next morning.
 */
export type AlertNotify = "report" | "wake";

export type AlertThreshold =
  /** Fires when the events (after `where`) total at least `atLeast` in the window. */
  | { atLeast: number; kind: "count" }
  /** Fires when none of the events (after `where`) appears in the window: the heartbeat of a job. */
  | { kind: "absence" }
  /** Fires when the p95 of `durationMs` of a route is above its `p95Ms` in `criticalRoutes`, with at least `minSamples` requests. */
  | { kind: "p95Ms"; minSamples: number };

export interface AlertSignal {
  /** Lowercase identifier; also the heading of its procedure in `docs/runbooks/alertas.md` (`#<id>`). */
  readonly id: string;
  readonly notify: AlertNotify;
  readonly severity: AlertSeverity;
  /** Events the signal reads (any of them counts), spelled as the code emits them. */
  readonly source: {
    readonly events: readonly string[];
    /** The filter on the fields of those events, in the words of the Workers Logs query. */
    readonly where?: string;
  };
  readonly threshold: AlertThreshold;
  readonly title: string;
  readonly windowMinutes: number;
}

/**
 * The routes whose latency is watched, by the label the `http_request_timed`
 * event carries in `route` (a Hono pattern, or `/rpc/<procedure>` for oRPC),
 * with the p95 limit in milliseconds of wall-clock time. The limits are a
 * first guess with no measurement behind them: they are revised with the real
 * numbers in Phase 14 (ADR 0095).
 */
export const criticalRoutes = [
  { p95Ms: 1500, route: "/rpc/sale/confirm" },
  { p95Ms: 3000, route: "/rpc/sync/push" },
  { p95Ms: 2000, route: "/rpc/sync/pull" },
  { p95Ms: 3000, route: "/rpc/sync/bootstrapPage" },
  { p95Ms: 1500, route: "/api/auth/*" },
  { p95Ms: 8000, route: "/api/products/:productId/media" },
] as const satisfies readonly { p95Ms: number; route: string }[];

export type CriticalRoute = (typeof criticalRoutes)[number]["route"];

const criticalRouteLimits: ReadonlyMap<string, number> = new Map(
  criticalRoutes.map(({ p95Ms, route }) => [route, p95Ms])
);

/** True when the route is one of `criticalRoutes` (the only ones that emit `http_request_timed`). */
export function isCriticalRoute(route: string): route is CriticalRoute {
  return criticalRouteLimits.has(route);
}

export const alertSignals = [
  {
    id: "http-5xx",
    notify: "wake",
    severity: "critical",
    source: {
      events: [
        "server_error",
        "auth_database_not_configured",
        "auth_password_pepper_missing",
        "better_auth_internal_error",
        "catalog_read_failed",
      ],
      where: "httpStatus >= 500, or the event is not server_error",
    },
    threshold: { atLeast: 5, kind: "count" },
    title: "Respostas 5xx",
    windowMinutes: 15,
  },
  {
    // a refund that did not finish became an incident: the customer's money, so one occurrence is enough
    id: "incidente-de-reembolso-aberto",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["billing_refund_pending_incident"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Reembolso não concluído virou incidente",
    windowMinutes: 60,
  },
  {
    // a rejected key fails every delivery, and the provider pauses the webhook after 15 failures
    id: "chave-do-provedor-recusada",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["billing_provider_rejected"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Provedor de cobrança recusou a chave do Polaris",
    windowMinutes: 60,
  },
  {
    // nothing tries again, neither a resource never found (answered 200) nor an event out of attempts with no store:
    // the fact has no effect unless a person reads it
    id: "webhook-de-cobranca-abandonado",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["billing_webhook_unresolved_given_up"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Evento de cobrança abandonado sem organização",
    windowMinutes: 60,
  },
  {
    // the notice consumer logs `activation_notice_email_misconfigured` as an incident (the switch is on with a
    // sending that cannot happen) and the cycle's notice is skipped; the sweep and the failed sends are the same
    // series failing
    id: "serie-falhando",
    notify: "wake",
    severity: "critical",
    source: {
      events: [
        "activation_notice_email_misconfigured",
        "activation_notice_failed",
        "activation_sweep_failed",
      ],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "A série de dicas falhou ao enviar ou ao varrer",
    windowMinutes: 60,
  },
  {
    // the screen answer is the same on purpose, so a revoked key or an unverified sender domain
    // breaks sign-up and recovery with nothing to see; sign-up traffic is low, so one occurrence is enough
    id: "email-de-acesso-falhando",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["auth_email_delivery_failed"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "E-mail de acesso (verificação, senha, desbloqueio) não saiu",
    windowMinutes: 60,
  },
  {
    id: "latencia-p95",
    notify: "report",
    severity: "warning",
    source: {
      events: ["http_request_timed"],
      where: 'route in criticalRoutes and outcome != "rejected"',
    },
    threshold: { kind: "p95Ms", minSamples: 20 },
    title: "Latência p95 em rota crítica",
    windowMinutes: 30,
  },
  {
    id: "dlq",
    notify: "report",
    severity: "warning",
    source: {
      events: [
        "queue_dead_letter_recorded",
        "queue_dead_letter_not_recorded",
        "queue_dead_letter_send_failed",
        "outbox_events_exhausted",
        "queue_message_failed",
      ],
    },
    threshold: { atLeast: 3, kind: "count" },
    title: "DLQ crescendo",
    windowMinutes: 60,
  },
  {
    id: "outbox-parado",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["scheduled_job_run"],
      where: 'job = "outbox.dispatch" and outcome = "success"',
    },
    threshold: { kind: "absence" },
    title: "Outbox parado (o despachante não conclui)",
    windowMinutes: 180,
  },
  {
    id: "outbox-falhando",
    notify: "report",
    severity: "warning",
    source: {
      events: ["outbox_send_failed", "outbox_event_unsendable"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Envio do outbox à fila falhando",
    windowMinutes: 120,
  },
  {
    id: "cobranca-reconcile",
    notify: "wake",
    severity: "critical",
    source: {
      events: [
        "billing_maintenance_incomplete",
        "billing_sweep_failed",
        "billing_event_retry_failed",
        "billing_grant_sweep_failed",
        "billing_usage_sweep_failed",
        "billing_webhook_processing_failed",
        "billing_notice_handover_failed",
        "billing_notice_record_failed",
        "billing_notice_sweep_failed",
        "billing_trial_setup_sweep_failed",
        "billing_unclaimed_trial_settle_failed",
        "billing_unclaimed_trials_incomplete",
        "billing_refund_safety_net_incomplete",
      ],
    },
    threshold: { atLeast: 3, kind: "count" },
    title: "Falha de reconcile da cobrança",
    windowMinutes: 180,
  },
  {
    id: "cobranca-provedor-nao-confirmou",
    notify: "report",
    severity: "warning",
    source: {
      events: ["billing_unavailable_refused"],
      where:
        'reason in ("previous_checkout_unverified", "previous_renewal_cancel_unverified")',
    },
    threshold: { atLeast: 3, kind: "count" },
    title:
      "Provedor de cobrança não confirmou o checkout ou o cancelamento antigo",
    windowMinutes: 180,
  },
  {
    id: "pix-cadastros-por-loja",
    notify: "report",
    severity: "warning",
    source: {
      events: ["billing_payer_customer_created"],
    },
    threshold: { atLeast: 5, kind: "count" },
    title: "Muitos documentos novos no Pix de uma loja",
    windowMinutes: 60,
  },
  {
    id: "erros-de-banco",
    notify: "wake",
    severity: "critical",
    source: {
      events: [
        "server_error",
        "scheduler_state_unavailable",
        "queue_ledger_unavailable",
        "legal_acceptance_unavailable",
      ],
      where: "sqlState exists, or the event is not server_error",
    },
    threshold: { atLeast: 3, kind: "count" },
    title: "Erros de banco",
    windowMinutes: 15,
  },
  {
    id: "agendador-falhando",
    notify: "report",
    severity: "warning",
    source: {
      events: [
        "scheduled_job_claim_failed",
        "scheduled_job_record_failed",
        "scheduled_job_handler_missing",
        "scheduled_job_run",
      ],
      where: 'outcome = "failure"',
    },
    threshold: { atLeast: 2, kind: "count" },
    title: "Jobs agendados falhando",
    windowMinutes: 180,
  },
  {
    id: "r2-e-midia",
    notify: "report",
    severity: "warning",
    source: {
      events: [
        "media_removed_asset_failed",
        "media_removed_asset_not_finalized",
        "media_removed_reconciliation_incomplete",
        "catalog_media_authorization_failed",
        "catalog_media_object_missing",
        "catalog_media_read_failed",
      ],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Falha do R2 ou da mídia",
    windowMinutes: 60,
  },
  {
    id: "cota-de-transformacao",
    notify: "report",
    severity: "warning",
    source: {
      events: ["media_transform_quota_exceeded"],
      where: 'errorCode = "9422"',
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Cota de transformações do Images esgotada (9422)",
    windowMinutes: 60,
  },
  {
    id: "rejeicao-no-sync",
    notify: "report",
    severity: "warning",
    source: {
      events: ["sync_push_command_rejected"],
      where:
        'reason in ("session_changed", "lease_invalid", "authorization_revoked")',
    },
    threshold: { atLeast: 10, kind: "count" },
    title: "Pico de rejeição no sync offline",
    windowMinutes: 15,
  },
  {
    id: "registro-de-acesso",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["auth_access_log_write_failed"],
    },
    threshold: { atLeast: 3, kind: "count" },
    title: "Falha ao gravar o registro de acesso",
    windowMinutes: 15,
  },
  {
    id: "aceite-no-cadastro",
    notify: "report",
    severity: "warning",
    source: {
      events: ["legal_acceptance_signup_record_failed"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Aceite dos termos não gravado no cadastro",
    windowMinutes: 1440,
  },
  {
    id: "link-de-verificacao",
    notify: "report",
    severity: "warning",
    source: {
      events: ["auth_verification_link_record_failed"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Cadastro sem e-mail de verificação (data do link não gravada)",
    windowMinutes: 1440,
  },
  {
    id: "apagamento-automatico",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["closure_auto_purge_volume_high"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Mais de 5 lojas encerradas entraram no apagamento automático em um dia",
    windowMinutes: 1440,
  },
  {
    id: "loja-encerrada-parada",
    notify: "report",
    severity: "warning",
    source: {
      events: ["closure_purge_overdue"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Loja encerrada parada: sem apagamento 30 dias depois de D, purge preso ou aviso sem entregar",
    windowMinutes: 1440,
  },
  {
    id: "purge-parado",
    notify: "report",
    severity: "warning",
    source: {
      events: [
        "organization_purge_stalled",
        "organization_purge_failure_not_recorded",
      ],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Purge de loja encerrada parado: um passo que falha na 3ª tentativa ou mais, ou um purge sem avançar em 24 h que nenhum log viu",
    windowMinutes: 1440,
  },
  {
    id: "aviso-de-encerramento-falhando",
    notify: "report",
    severity: "warning",
    source: {
      events: ["closure_notice_email_failed"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Falha no envio do e-mail de aviso do encerramento (provedor fora ou endereço recusado)",
    windowMinutes: 1440,
  },
  {
    id: "checkout-pago-no-encerramento",
    notify: "report",
    severity: "warning",
    source: {
      events: ["billing_closure_paid_checkout_refund_pending"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Checkout aprovado e pago durante o descarte do encerramento (reembolso à mão)",
    windowMinutes: 1440,
  },
  {
    id: "rede-de-reembolso-parada",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["billing_refund_rearm_exhausted"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Rede do reembolso parada numa loja (10ª falha ao cancelar a renovação)",
    windowMinutes: 60,
  },
  {
    id: "incidente-de-reembolso-nao-gravado",
    notify: "wake",
    severity: "critical",
    source: {
      events: [
        "billing_refund_pending_incident_failed",
        "billing_amount_mismatch_incident_failed",
      ],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Incidente do reembolso não gravado",
    windowMinutes: 60,
  },
  {
    // a Pix Automático revocation the read back may never show: the webhook only reads (ADR 0101), so a person
    // confirms it in Woovi's panel and cancels the renewal from the Admin; the loss until then is bounded (no debit
    // without an authorization), so it is reported, not waking
    id: "pix-revogacao-nao-mostrada",
    notify: "report",
    severity: "warning",
    source: {
      events: ["billing_woovi_revocation_not_shown"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Revogação do Pix Automático que a releitura não mostra (assinatura ACTIVE sem status)",
    windowMinutes: 1440,
  },
  {
    // every command of an operator that reached a provider wakes the other person of the Access (ADR 0105): the
    // Admin has no second approval, so the other person sees each one as it happens
    id: "comando-de-cobranca-do-operador",
    notify: "wake",
    severity: "critical",
    source: {
      events: ["billing_operator_command"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Operador cancelou uma renovação ou reembolsou pelo Admin",
    windowMinutes: 15,
  },
  {
    // the refused 31st reveal of an operator leaves no audit row (ADR 0072), so this event is the only trace of a read in
    // bulk; it is reported, not waking, because one refusal can be a long legitimate attendance
    id: "revelacoes-por-hora",
    notify: "report",
    severity: "warning",
    source: {
      events: ["admin_reveal_rate_limited"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Operador chegou ao limite de revelações de dado pessoal por hora",
    windowMinutes: 60,
  },
  {
    // a stop is the series doing its job, not a failure: it is reported so the origin of the complaint is looked at the
    // same day (the account of the provider is shared with sign-in and billing e-mails), not to wake anyone
    id: "serie-parada",
    notify: "report",
    severity: "warning",
    source: {
      events: ["activation_series_stopped"],
      where: "stopped = true",
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "A série de dicas parou depois de uma reclamação de spam",
    windowMinutes: 1440,
  },
  {
    id: "aviso-nao-entregue",
    notify: "report",
    severity: "warning",
    source: {
      events: [
        "activation_notice_delivery_window_passed",
        "billing_notice_delivery_window_passed",
        "billing_notice_failed",
      ],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Aviso de dica ou de cobrança que perdeu a janela de 23 h, ou e-mail de cobrança recusado",
    windowMinutes: 1440,
  },
  {
    id: "cobranca-fato-estranho",
    notify: "report",
    severity: "warning",
    source: {
      events: [
        "billing_trial_fact_without_claim",
        "billing_webhook_state_not_shown",
        "billing_webhook_fact_event_malformed",
        "billing_provider_response_malformed",
      ],
    },
    threshold: { atLeast: 1, kind: "count" },
    title:
      "Fato ou resposta de cobrança fora da forma esperada (olhar no mesmo dia)",
    windowMinutes: 1440,
  },
  {
    // a limiter that cannot answer does not refuse the request, so it goes through without the check
    id: "limitador-indisponivel",
    notify: "report",
    severity: "warning",
    source: {
      events: ["rate_limit_unavailable"],
    },
    threshold: { atLeast: 1, kind: "count" },
    title: "Limitador de taxa indisponível (a requisição segue sem a checagem)",
    windowMinutes: 1440,
  },
] as const satisfies readonly AlertSignal[];

export type AlertSignalId = (typeof alertSignals)[number]["id"];

/** Every event name the registry reads, once each. */
export function alertSourceEvents(): string[] {
  return [
    ...new Set(alertSignals.flatMap((signal) => signal.source.events)),
  ].sort();
}

/**
 * `logger.error` events that deliberately have no signal, each with the
 * reason. A test fails for an error event that is neither in `alertSignals`
 * nor here, so a new one cannot go without a decision.
 */
export const errorEventsWithoutSignal = [
  {
    event: "queue_ledger_not_recorded",
    reason:
      "the work was done and the next delivery finds the handler idempotent; nobody has to act",
  },
  {
    event: "billing_woovi_reconcile_failed",
    reason:
      "fails every hour until the Woovi sandbox answers again (Gate 7); joins cobranca-reconcile, and the staging policy 4, when it does",
  },
  {
    event: "billing_woovi_reconcile_incomplete",
    reason:
      "the partial form of billing_woovi_reconcile_failed, the same reason and the same destination",
  },
  {
    event: "activation_return_freeze_failed",
    reason:
      "the failure also leaves the hourly billing job incomplete, which agendador-falhando reads; each cohort week has 10 days of hourly tries and a week without a row reads as unavailable, so one failed hour costs nothing",
  },
  {
    event: "organization_purge_step_failed",
    reason:
      "from the 3rd attempt the job emits organization_purge_stalled with it, which purge-parado reads; counting both would double the alert",
  },
] as const satisfies readonly { event: string; reason: string }[];
