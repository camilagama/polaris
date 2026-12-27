import type { BillingFact, BillingRecord } from "@polaris/domain/billing/facts";
import { BILLING_NOTICE_KINDS } from "@polaris/domain/billing/notices";
import { outboxIdempotencyKey } from "@polaris/domain/events/outbox";
import { logger } from "@polaris/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { billingNoticeContent } from "./billing/emails/billing-notice-email";
import {
  type BillingNoticeDelivery,
  type BillingNoticeDependencies,
  type BillingNoticeStoreFacts,
  billingNoticeEmailOf,
  handleBillingNotice,
} from "./billing/notice-consumer";
import type { ClosureNoticeSender } from "./privacy/closure-notice-email";

const ORIGIN = "https://app.example.invalid";
const NOTICE = "0199f0aa-2b3c-7d4e-8f90-123456789abc";
const ORG = "org_store_name";
const EVENT_ID = "0199f0aa-1111-7000-8000-000000000002";
const PROVIDER_REF = "sub_test_1";
const NOW = new Date("2026-10-24T15:00:00.000Z");
const ACCESS_ENDS_AT = new Date("2026-11-20T15:00:00.000Z");
const PERIOD_ENDS_AT = new Date("2026-11-24T14:00:00.000Z");
const GRACE_PAID_END = "2026-10-24T15:00:00.000Z";
const GRACE_ENDS_AT = new Date("2026-10-31T15:00:00.000Z");
const YEAR_ENDS_AT = new Date("2026-10-31T15:00:00.000Z");

// every control that can turn the direction of the text around it
const BIDI_CONTROLS = [
  0x06_1c, 0x20_0e, 0x20_0f, 0x20_2a, 0x20_2b, 0x20_2c, 0x20_2d, 0x20_2e,
  0x20_66, 0x20_67, 0x20_68, 0x20_69,
].map((code) => String.fromCodePoint(code));
const RIGHT_TO_LEFT = String.fromCodePoint(0x20_2e);

const EVERY_CONTROL = `Loja ${BIDI_CONTROLS.join("")}axe.exe`;
const ONLY_CONTROLS = BIDI_CONTROLS.join("");
// a family joined by U+200D, one accent composed and one decomposed
const FAMILY = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200d\u{1f466}";
const FAMILY_AND_ACCENTS = `Ateliê ${FAMILY} Cafe\u0301`;

// the padding react-email writes after the preview has its own U+200E and U+200F, whatever the name
const PREVIEW_PADDING = "\u00a0\u200c\u200b\u200d\u200e\u200f\ufeff";

function record(overrides: Partial<BillingRecord> = {}): BillingRecord {
  return {
    accessEndsAt: ACCESS_ENDS_AT,
    cancelAtPeriodEnd: false,
    cycleMonths: 1,
    lastFactAt: null,
    pendingCycleMonths: null,
    revoked: null,
    state: "active",
    trialConsumed: true,
    ...overrides,
  };
}

function eventOf(fact: BillingFact) {
  return { fact, id: EVENT_ID, providerRef: PROVIDER_REF };
}

const chargeSucceeded = eventOf({
  amount: { currency: "BRL", value: "29.90" },
  cycleMonths: 1,
  occurredAt: new Date("2026-10-24T14:00:00.000Z"),
  periodEndsAt: PERIOD_ENDS_AT,
  type: "charge_succeeded",
});

function delivery(
  overrides: Partial<BillingNoticeDelivery> &
    Pick<BillingNoticeDelivery, "kind">
): BillingNoticeDelivery {
  return {
    currentChargeAmount: null,
    currentChargeEventId: null,
    cycleMonths: 1,
    dedupeKey: PROVIDER_REF,
    dueAt: new Date(NOW.getTime() - 60_000),
    event: null,
    firstAttemptedAt: null,
    firstChargeAmount: null,
    firstChargeAt: null,
    firstChargeEventId: null,
    firstChargeOn: null,
    noticeId: NOTICE,
    organizationId: ORG,
    overLimitSince: null,
    paidSinceNotice: false,
    priceAmount: "24.90",
    provider: "asaas",
    providerRef: PROVIDER_REF,
    record: record(),
    recordedAt: new Date(NOW.getTime() - 11 * 60_000),
    refundRequestedAt: null,
    renewalFailedSentAt: [],
    trialStartedSentAt: null,
    ...overrides,
  };
}

function renewalFailed(milestone: "d0" | "d3" | "dlast") {
  return delivery({
    currentChargeAmount: "24.90",
    dedupeKey: `${GRACE_PAID_END}:${milestone}`,
    kind: "renewal_failed",
    record: record({ accessEndsAt: GRACE_ENDS_AT, state: "grace" }),
  });
}

// one of each sentence that writes the store; `subject` and `preview` say whether that part names it
const CASES: readonly {
  delivery: BillingNoticeDelivery;
  label: string;
  preview: boolean;
  subject: boolean;
}[] = [
  {
    delivery: delivery({
      firstChargeOn: "2026-10-29",
      kind: "trial_started",
      record: record({ state: "trialing" }),
    }),
    label: "teste começou",
    preview: true,
    subject: false,
  },
  {
    delivery: delivery({
      firstChargeOn: "2026-10-24",
      kind: "trial_started",
      record: record({ state: "trialing" }),
    }),
    label: "teste começou e cobra hoje",
    preview: true,
    subject: false,
  },
  {
    delivery: delivery({
      firstChargeOn: "2026-10-25",
      kind: "trial_charge_eve",
      record: record({ state: "trialing" }),
    }),
    label: "véspera da primeira cobrança",
    preview: true,
    subject: false,
  },
  {
    delivery: delivery({
      kind: "first_charge_failed",
      record: record({ state: "free" }),
    }),
    label: "primeira cobrança falhou",
    preview: true,
    subject: false,
  },
  {
    delivery: renewalFailed("d0"),
    label: "renovação falhou, d0",
    preview: false,
    subject: false,
  },
  {
    delivery: renewalFailed("d3"),
    label: "renovação falhou, d3",
    preview: false,
    subject: true,
  },
  {
    delivery: renewalFailed("dlast"),
    label: "renovação falhou, véspera do fim",
    preview: false,
    subject: true,
  },
  {
    delivery: delivery({
      dedupeKey: "2026-10-24T12:00:00.000Z",
      kind: "access_ended",
      record: record({ state: "free" }),
    }),
    label: "voltou ao plano Free",
    preview: false,
    subject: true,
  },
  {
    delivery: delivery({
      dedupeKey: EVENT_ID,
      event: chargeSucceeded,
      firstChargeAt: new Date("2026-10-24T14:00:00.000Z"),
      firstChargeEventId: EVENT_ID,
      kind: "charge_receipt",
    }),
    label: "recibo da primeira cobrança",
    preview: false,
    subject: false,
  },
  {
    delivery: delivery({
      dedupeKey: EVENT_ID,
      event: chargeSucceeded,
      kind: "charge_receipt",
    }),
    label: "recibo da renovação",
    preview: false,
    subject: false,
  },
  {
    delivery: delivery({
      kind: "renewal_cancelled",
      record: record({ cancelAtPeriodEnd: true, state: "trialing" }),
    }),
    label: "renovação cancelada no teste",
    preview: false,
    subject: false,
  },
  {
    delivery: delivery({
      kind: "renewal_cancelled",
      record: record({ cancelAtPeriodEnd: true }),
    }),
    label: "renovação cancelada no Pro",
    preview: false,
    subject: false,
  },
  {
    delivery: delivery({
      dedupeKey: EVENT_ID,
      event: eventOf({
        amount: { currency: "BRL", value: "29.90" },
        occurredAt: new Date("2026-10-24T14:00:00.000Z"),
        periodEndsAt: PERIOD_ENDS_AT,
        type: "charge_refunded",
      }),
      kind: "refund_confirmed",
      record: record({
        revoked: {
          periodEndsAt: PERIOD_ENDS_AT,
          priorCancelAtPeriodEnd: false,
          priorState: "active",
          reason: "refund",
        },
        state: "free",
      }),
    }),
    label: "devolução",
    preview: true,
    subject: false,
  },
  {
    delivery: delivery({
      currentChargeAmount: "249.00",
      cycleMonths: 12,
      dedupeKey: YEAR_ENDS_AT.toISOString(),
      kind: "annual_renewal_reminder",
      record: record({ accessEndsAt: YEAR_ENDS_AT, cycleMonths: 12 }),
    }),
    label: "lembrete da renovação anual",
    preview: true,
    subject: false,
  },
];

function factsOf(name: string): BillingNoticeStoreFacts {
  return {
    closed: false,
    name,
    ownerActive: true,
    timeZone: "America/Sao_Paulo",
    variantLimit: 50,
    variants: 10,
  };
}

/** Sends the notice by the consumer itself and gives back what reached the provider, with the preview of its content. */
async function send(found: BillingNoticeDelivery, name: string) {
  const sender = vi.fn<ClosureNoticeSender>(() =>
    Promise.resolve({ outcome: "sent" })
  );
  const done = () => Promise.resolve(true);
  const dependencies: BillingNoticeDependencies = {
    billingEmail: {
      apiKey: "re_test_key_not_real",
      appOrigin: ORIGIN,
      from: "Polaris <avisos@example.invalid>",
      supportEmail: "suporte@example.invalid",
    },
    notices: {
      claim: () => Promise.resolve(found),
      listOwed: () => Promise.resolve([]),
      markAttempted: done,
      markFailed: done,
      markSent: done,
      markSkipped: done,
    },
    now: () => NOW,
    recipients: {
      recipient: () =>
        Promise.resolve({ email: "dono@example.invalid", verified: true }),
    },
    send: sender,
    stores: { storeOf: () => Promise.resolve(factsOf(name)) },
  };

  const outcome = await handleBillingNotice(dependencies, {
    attempt: 1,
    correlationId: "corr_1",
    event: { noticeId: NOTICE },
    eventId: "0199f0aa-0000-7000-8000-000000000001",
    idempotencyKey: outboxIdempotencyKey("billing.notice", NOTICE),
    organizationId: ORG,
    type: "billing.notice",
    version: 1,
  });
  expect(outcome).toBe("sent");
  const message = sender.mock.calls[0]?.[0];
  if (!message) {
    throw new Error("nothing was sent");
  }
  return {
    html: message.html
      .replaceAll(PREVIEW_PADDING, "")
      .replaceAll("<!-- -->", ""),
    subject: message.subject,
    text: message.text,
  };
}

// the content of the e-mail the consumer builds, for the preview, which is not a field of the message
function previewOf(found: BillingNoticeDelivery, name: string): string {
  const email = billingNoticeEmailOf(found, factsOf(name), ORIGIN);
  if (!email) {
    throw new Error("no e-mail");
  }
  return billingNoticeContent(email).preview;
}

function flat(value: string): string {
  return value.replaceAll(/\s+/g, " ");
}

// the heading goes out in capitals in the plain text
function anyCase(value: string): string {
  return flat(value).toLocaleLowerCase("pt-BR");
}

beforeEach(() => {
  vi.spyOn(logger, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("o nome da loja nos e-mails da cobrança, pelo consumidor", () => {
  it("cobre cada tipo de aviso que envia", () => {
    expect(new Set(CASES.map((item) => item.delivery.kind))).toEqual(
      new Set(BILLING_NOTICE_KINDS.filter((kind) => kind !== "welcome"))
    );
  });

  describe.each(CASES)("$label", (item) => {
    it("sai sem os controles de direção no assunto, na prévia, no HTML e no texto puro", async () => {
      const message = await send(item.delivery, EVERY_CONTROL);
      const parts = [message.subject, message.html, message.text];

      for (const part of parts) {
        for (const control of BIDI_CONTROLS) {
          expect(
            part.includes(control),
            `U+${control.codePointAt(0)?.toString(16)}`
          ).toBe(false);
        }
      }
      expect(flat(message.html)).toContain("Loja axe.exe");
      expect(anyCase(message.text)).toContain(anyCase("Loja axe.exe"));
      expect(message.subject.includes("Loja axe.exe")).toBe(item.subject);
      if (item.preview) {
        // the text of the preview is in the HTML sent, not only in the content built here
        const preview = previewOf(item.delivery, "Loja axe.exe");
        expect(preview).toContain("Loja axe.exe");
        expect(message.html).toContain(preview);
      }
    });

    it("é enviado com o nome como veio quando ele é só de controles", async () => {
      const message = await send(item.delivery, ONLY_CONTROLS);

      expect(message.html).toContain(ONLY_CONTROLS);
      expect(message.subject.includes(ONLY_CONTROLS)).toBe(item.subject);
    });

    it("mantém emoji de família e acentos como vieram", async () => {
      const message = await send(item.delivery, FAMILY_AND_ACCENTS);

      expect(flat(message.html)).toContain(FAMILY_AND_ACCENTS);
      expect(anyCase(message.text)).toContain(anyCase(FAMILY_AND_ACCENTS));
      expect(message.subject.includes(FAMILY_AND_ACCENTS)).toBe(item.subject);
    });
  });
});

describe("o corte em 24 do assunto, contado depois da limpeza", () => {
  const found = renewalFailed("d3");
  const spread = (name: string) => Array.from(name).join(RIGHT_TO_LEFT);

  it("um nome de 24 entre controles sai inteiro", async () => {
    const name = "a".repeat(24);

    const message = await send(found, spread(name));

    expect(message.subject.endsWith(` ${name}`)).toBe(true);
  });

  it("um nome de 25 entre controles é cortado em 24", async () => {
    const message = await send(found, spread("a".repeat(25)));

    expect(message.subject.endsWith(` ${"a".repeat(24)}…`)).toBe(true);
  });
});
