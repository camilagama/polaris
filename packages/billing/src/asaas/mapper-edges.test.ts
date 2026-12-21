import { describe, expect, it } from "vitest";
import { JsonNumber } from "../json";
import { ProviderResponseMalformedError } from "../provider-port";
import {
  asaasEventKind,
  mapAsaasPaymentEvent,
  pickAsaasCheckout,
  pickAsaasPayment,
  pickAsaasSubscription,
  reconcileAsaasSubscription,
  refundableCharge,
  subscriptionsOfCheckout,
} from "./mapper";
import {
  CHECKOUT_ID,
  paymentJson,
  SUBSCRIPTION_ID,
  subscriptionJson,
} from "./test-fixtures";

const subscription = pickAsaasSubscription(subscriptionJson());

function charge(overrides: Record<string, unknown> = {}) {
  return pickAsaasPayment(
    paymentJson({ value: new JsonNumber("24.90"), ...overrides })
  );
}

const WEBHOOK_AT = new Date("2026-10-27T12:00:00.000Z");

function eventOf(eventType: string, status: string) {
  return mapAsaasPaymentEvent({
    eventType,
    now: WEBHOOK_AT,
    occurredAt: WEBHOOK_AT,
    payment: charge({ status }),
    providerEventId: "evt_abc",
    subscription,
  }).map((entry) => entry.fact.type);
}

describe("refundableCharge: the day in São Paulo", () => {
  const dueOn27 = charge({ originalDueDate: "2026-10-27" });

  it("does not take a charge due tomorrow in São Paulo, even when it is already the 27th in UTC", () => {
    expect(
      refundableCharge(
        [dueOn27],
        subscription,
        new Date("2026-10-27T02:59:00Z")
      )
    ).toBeNull();
  });

  it("takes it from midnight in São Paulo", () => {
    expect(
      refundableCharge(
        [dueOn27],
        subscription,
        new Date("2026-10-27T03:00:00Z")
      )
    ).toEqual(dueOn27);
  });
});

describe("a charge with a refund or a chargeback in progress", () => {
  it("still gives the confirmation of a charge that is being refunded", () => {
    expect(eventOf("PAYMENT_CONFIRMED", "REFUND_IN_PROGRESS")).toEqual([
      "charge_succeeded",
    ]);
    expect(eventOf("PAYMENT_OVERDUE", "REFUND_IN_PROGRESS")).toEqual([]);
  });

  it("reads a charge being refunded as paid in the reconciliation", () => {
    const facts = reconcileAsaasSubscription({
      now: WEBHOOK_AT,
      payments: [
        charge({ dateCreated: "2026-10-26", status: "REFUND_IN_PROGRESS" }),
      ],
      subscription,
    }).map((entry) => entry.fact.type);
    expect(facts).toEqual(["charge_succeeded"]);
  });

  it("gives the dispute of a charge in chargeback dispute", () => {
    expect(
      eventOf("PAYMENT_CHARGEBACK_REQUESTED", "CHARGEBACK_DISPUTE")
    ).toEqual(["charge_disputed"]);
  });

  it("reads a charge in chargeback dispute as disputed in the reconciliation", () => {
    const facts = reconcileAsaasSubscription({
      now: WEBHOOK_AT,
      payments: [
        charge({ dateCreated: "2026-10-26", status: "CHARGEBACK_DISPUTE" }),
      ],
      subscription,
    }).map((entry) => entry.fact.type);
    expect(facts).toEqual(["charge_succeeded", "charge_disputed"]);
  });
});

describe("pickAsaasPayment edges", () => {
  it("refuses an amount that is not a JSON number", () => {
    expect(() => pickAsaasPayment(paymentJson({ value: "24.90" }))).toThrow(
      ProviderResponseMalformedError
    );
    expect(() => pickAsaasPayment(paymentJson({ value: undefined }))).toThrow(
      ProviderResponseMalformedError
    );
  });

  it("refuses a charge that does not say whether it was deleted", () => {
    expect(() =>
      pickAsaasPayment(
        paymentJson({ deleted: undefined, value: new JsonNumber("24.90") })
      )
    ).toThrow(ProviderResponseMalformedError);
    expect(() =>
      pickAsaasPayment(
        paymentJson({ deleted: "false", value: new JsonNumber("24.90") })
      )
    ).toThrow(ProviderResponseMalformedError);
  });
});

describe("subscriptionsOfCheckout edges", () => {
  it("gives nothing for a checkout ID that is not one, even for a subscription that shows none", () => {
    const withoutCheckout = [
      subscriptionJson({ checkoutSession: null }),
      subscriptionJson({ checkoutSession: undefined }),
    ];
    expect(subscriptionsOfCheckout(withoutCheckout, "not-a-checkout")).toEqual(
      []
    );
  });

  it("still gives the subscription of the checkout", () => {
    expect(
      subscriptionsOfCheckout([subscriptionJson()], CHECKOUT_ID).map(
        (entry) => entry.id
      )
    ).toEqual([SUBSCRIPTION_ID]);
  });
});

describe("pickAsaasCheckout edges", () => {
  it("lowercases the ID and passes on the normalized link", () => {
    expect(
      pickAsaasCheckout({
        id: CHECKOUT_ID.toUpperCase(),
        link: "HTTPS://WWW.ASAAS.COM/checkoutSession/show?id=abc",
      })
    ).toEqual({
      id: CHECKOUT_ID,
      link: "https://www.asaas.com/checkoutSession/show?id=abc",
    });
  });
});

describe("asaasEventKind edges", () => {
  it.each(["constructor", "toString", "hasOwnProperty", "__proto__"])(
    "does not read the inherited name %s as a payment event",
    (name) => {
      expect(asaasEventKind(name)).toBe("ignored");
    }
  );
});
