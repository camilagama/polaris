import { describe, expect, it } from "vitest";
import { incidentCauseText, incidentKindText } from "./format";
import { byTag, type FakeElement } from "./test-dom";
import { json, mount, OWNER, screenContext } from "./test-page";
import type { OperationalIncidentSummary } from "./types";

// The page's script may not import the database (the Biome guard of apps/admin/ui), so the pairs of the check
// `operational_incidents_cause_allowed` are written here.
const ACCEPTED = [
  [
    "queue_dead_letter",
    "retries_exhausted",
    "Fila de mensagens",
    "Tentativas esgotadas",
  ],
  [
    "queue_dead_letter",
    "invalid_envelope",
    "Fila de mensagens",
    "Mensagem inválida",
  ],
  [
    "queue_dead_letter",
    "unknown_type",
    "Fila de mensagens",
    "Tipo de mensagem desconhecido",
  ],
  [
    "queue_dead_letter",
    "wrong_queue",
    "Fila de mensagens",
    "Mensagem na fila errada",
  ],
  [
    "outbox_attempts_exhausted",
    "attempts_exhausted",
    "Envio da caixa de saída",
    "Tentativas esgotadas",
  ],
  [
    "billing_reference_mismatch",
    "reference_mismatch",
    "Referência da cobrança",
    "Referência diferente da assinatura",
  ],
  [
    "billing_reference_mismatch",
    "reference_unresolved",
    "Referência da cobrança",
    "Assinatura não encontrada",
  ],
  [
    "billing_refund_pending",
    "refund_not_completed",
    "Reembolso pendente",
    "Reembolso não concluído",
  ],
  [
    "billing_refund_pending",
    "refund_rearm_exhausted",
    "Reembolso pendente",
    "Cancelamento da renovação não confirmado",
  ],
  [
    "billing_amount_mismatch",
    "amount_mismatch",
    "Valor da cobrança em vigor",
    "Valor registrado diferente do provedor",
  ],
] as const;

const BILLING = [
  [
    "billing_reference_mismatch",
    "reference_mismatch",
    "billing.payment_confirmed",
    "Referência da cobrança",
    "Referência diferente da assinatura",
  ],
  [
    "billing_reference_mismatch",
    "reference_unresolved",
    "billing.payment_confirmed",
    "Referência da cobrança",
    "Assinatura não encontrada",
  ],
  [
    "billing_refund_pending",
    "refund_not_completed",
    "billing.refund_pending",
    "Reembolso pendente",
    "Reembolso não concluído",
  ],
  [
    "billing_refund_pending",
    "refund_rearm_exhausted",
    "billing.refund_rearm",
    "Reembolso pendente",
    "Cancelamento da renovação não confirmado",
  ],
] as const;

const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const WHO = json({
  ...OWNER,
  capabilities: ["operational_incident:read", "platform:read"],
});

const incidentOf = (
  kind: string,
  cause: string,
  subject: string
): OperationalIncidentSummary => ({
  cause,
  deadEvents: 0,
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  id: INCIDENT,
  kind,
  lastReference: null,
  lastSeenAt: "2026-10-28T13:05:00.000Z",
  occurrenceCount: 1,
  subject,
});

const listScreen = (incident: OperationalIncidentSummary) =>
  mount(
    [json({ incidents: [incident], next: null })],
    WHO,
    undefined,
    screenContext({ screen: "incidentes" })
  );

const detailScreen = (incident: OperationalIncidentSummary) => {
  const { deadEvents: _deadEvents, ...facts } = incident;
  return mount(
    [json({ events: [], incident: facts, next: null })],
    WHO,
    undefined,
    screenContext({ id: INCIDENT, screen: "incidente" })
  );
};

const textsOf = (root: FakeElement, tag: string) =>
  byTag(root, tag).map((element) => element.textContent);

describe("every kind and cause the database accepts", () => {
  it.each(ACCEPTED)(
    "%s / %s has its own words",
    (kind, cause, kindText, causeText) => {
      expect(incidentKindText(kind)).toBe(kindText);
      expect(incidentCauseText(cause)).toBe(causeText);
    }
  );

  it("leaves a kind or cause the page does not know as itself, after 'desconhecido'", () => {
    expect(incidentKindText("billing_new_kind")).toBe(
      "tipo desconhecido: billing_new_kind"
    );
    expect(incidentCauseText("new_cause")).toBe(
      "causa desconhecida: new_cause"
    );
  });
});

describe("a billing failure on screen", () => {
  it.each(BILLING)(
    "the list names %s / %s, and so does its link",
    async (kind, cause, subject, kindText, causeText) => {
      const { root } = await listScreen(incidentOf(kind, cause, subject));

      expect(textsOf(root, "td").slice(0, 3)).toEqual([
        kindText,
        causeText,
        subject,
      ]);
      expect(
        byTag(root, "a").map((link) => link.getAttribute("aria-label"))
      ).toEqual([`Ver falha de envio: ${causeText}, ${subject}`]);
    }
  );

  it.each(BILLING)(
    "the detail names %s / %s",
    async (kind, cause, subject, kindText, causeText) => {
      const { root } = await detailScreen(incidentOf(kind, cause, subject));

      expect(textsOf(root, "dd").slice(0, 3)).toEqual([
        kindText,
        causeText,
        subject,
      ]);
    }
  );
});
