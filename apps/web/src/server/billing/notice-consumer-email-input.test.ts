import type { BillingRecord } from "@polaris/domain/billing/facts";
import { describe, expect, it } from "vitest";
import {
  type BillingNoticeDelivery,
  type BillingNoticeStoreFacts,
  billingNoticeEmailOf,
} from "./notice-consumer";

const ORIGIN = "https://app.example.invalid";
const PAID_END = "2026-11-17T15:00:00.000Z";
const ACCESS_ENDS_AT = new Date("2026-11-20T15:00:00.000Z");

const store: BillingNoticeStoreFacts = {
  closed: false,
  name: "Loja de Teste",
  ownerActive: true,
  timeZone: "America/Sao_Paulo",
  variantLimit: 50,
  variants: 10,
};

function record(overrides: Partial<BillingRecord> = {}): BillingRecord {
  return {
    accessEndsAt: ACCESS_ENDS_AT,
    cancelAtPeriodEnd: false,
    cycleMonths: 1,
    lastFactAt: null,
    pendingCycleMonths: null,
    revoked: null,
    state: "grace",
    trialConsumed: true,
    ...overrides,
  };
}

function delivery(
  overrides: Partial<BillingNoticeDelivery>
): BillingNoticeDelivery {
  return {
    currentChargeAmount: null,
    currentChargeEventId: null,
    cycleMonths: 1,
    dedupeKey: "unused",
    dueAt: new Date("2026-11-18T14:00:00.000Z"),
    event: null,
    firstAttemptedAt: null,
    firstChargeAmount: null,
    firstChargeAt: null,
    firstChargeEventId: null,
    firstChargeOn: null,
    kind: "renewal_failed",
    noticeId: "0199f0aa-2b3c-7d4e-8f90-123456789abc",
    organizationId: "org_edges",
    overLimitSince: null,
    paidSinceNotice: false,
    priceAmount: null,
    provider: "asaas",
    providerRef: "sub_1",
    record: record(),
    recordedAt: new Date("2026-11-18T14:00:00.000Z"),
    refundRequestedAt: null,
    renewalFailedSentAt: [],
    trialStartedSentAt: null,
    ...overrides,
  };
}

const emailOf = (input: BillingNoticeDelivery) =>
  billingNoticeEmailOf(input, store, ORIGIN);

describe("o e-mail de renovação que falhou, montado do aviso", () => {
  it("d0 leva o valor da renovação e o meio de pagamento", () => {
    expect(
      emailOf(
        delivery({
          currentChargeAmount: "24.90",
          dedupeKey: `${PAID_END}:d0`,
        })
      )
    ).toEqual({
      accessEndsAt: ACCESS_ENDS_AT,
      amount: "24.90",
      kind: "renewal_failed",
      method: "card",
      milestone: "d0",
      store: {
        appOrigin: ORIGIN,
        name: "Loja de Teste",
        timeZone: store.timeZone,
      },
    });
  });

  it.each(["d3", "dlast"] as const)(
    "%s leva o dia local do aviso e nenhum valor",
    (milestone) => {
      expect(
        emailOf(
          delivery({
            currentChargeAmount: "24.90",
            dedupeKey: `${PAID_END}:${milestone}`,
            dueAt: new Date("2026-11-19T01:00:00.000Z"),
          })
        )
      ).toEqual({
        accessEndsAt: ACCESS_ENDS_AT,
        kind: "renewal_failed",
        milestone,
        store: {
          appOrigin: ORIGIN,
          name: "Loja de Teste",
          timeZone: store.timeZone,
        },
        today: "2026-11-18",
      });
    }
  );

  it("d0 sem valor da renovação não é enviado", () => {
    expect(
      emailOf(
        delivery({ currentChargeAmount: null, dedupeKey: `${PAID_END}:d0` })
      )
    ).toBeNull();
  });

  it("d0 sem meio de pagamento conhecido não é enviado", () => {
    expect(
      emailOf(
        delivery({
          currentChargeAmount: "24.90",
          dedupeKey: `${PAID_END}:d0`,
          provider: null,
        })
      )
    ).toBeNull();
  });
});

describe("o e-mail de reembolso confirmado, montado do aviso", () => {
  it("sem o fato do reembolso, diz o valor da primeira cobrança e não o da cobrança atual", () => {
    expect(
      emailOf(
        delivery({
          currentChargeAmount: "44.90",
          event: null,
          firstChargeAmount: "19.90",
          kind: "refund_confirmed",
        })
      )
    ).toMatchObject({ amount: "19.90", kind: "refund_confirmed" });
  });
});

describe("o lembrete da renovação anual, montado do aviso", () => {
  it("diz o último dia coberto, não o dia seguinte, quando o acesso termina à meia-noite de São Paulo", () => {
    expect(
      emailOf(
        delivery({
          currentChargeAmount: "299.00",
          currentChargeEventId: "evt",
          cycleMonths: 12,
          kind: "annual_renewal_reminder",
          record: record({
            accessEndsAt: new Date("2027-11-21T03:00:00.000Z"),
            cycleMonths: 12,
            state: "active",
          }),
        })
      )
    ).toMatchObject({ chargeOn: "2027-11-20" });
  });
});
