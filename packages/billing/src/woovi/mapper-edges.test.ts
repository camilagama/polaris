import { describe, expect, it } from "vitest";
import { parseProviderJson } from "../json";
import { ProviderResponseMalformedError } from "../provider-port";
import {
  mapWooviInstallmentEvent,
  mapWooviSubscriptionEvent,
  pickWooviEndToEndId,
  pickWooviInstallment,
  pickWooviSubscription,
  refundableInstallment,
  type WooviInstallment,
  type WooviSubscription,
  wooviAuthorizationForm,
} from "./mapper";
import {
  installmentJson,
  OTHER_INSTALLMENT_ID,
  OTHER_SUBSCRIPTION_ID,
  SUBSCRIPTION_ID,
  subscriptionJson,
} from "./test-fixtures";

const parsed = (value: unknown) => parseProviderJson(JSON.stringify(value));
const NOW = new Date("2026-10-28T15:00:00.000Z");

const subscription = (
  overrides: Partial<WooviSubscription> = {}
): WooviSubscription => ({
  authorization: null,
  cycleMonths: 1,
  id: SUBSCRIPTION_ID,
  journey: "ONLY_RECURRENCY",
  status: "ACTIVE",
  type: "PIX_RECURRING",
  ...overrides,
});

const installment = (
  overrides: Partial<WooviInstallment> = {}
): WooviInstallment => ({
  amount: "24.90",
  charge: "CONCLUDED",
  chargeOn: "2026-10-27",
  id: OTHER_INSTALLMENT_ID,
  status: "COMPLETED",
  subscriptionId: SUBSCRIPTION_ID,
  ...overrides,
});

describe("pickWooviInstallment", () => {
  it("reads the day of an instant written without milliseconds", () => {
    const picked = pickWooviInstallment(
      parsed(installmentJson({ dateGenerateCharge: "2026-10-27T12:00:00Z" }))
    );

    expect(picked.chargeOn).toBe("2026-10-27");
  });

  it("reads an amount of 15 digits of cents", () => {
    const picked = pickWooviInstallment(
      parsed(installmentJson({ value: 999_999_999_999_999 }))
    );

    expect(picked.amount).toBe("9999999999999.99");
  });

  it("refuses an installment whose own ID is a subscription's", () => {
    expect(() =>
      pickWooviInstallment(
        parsed(installmentJson({ globalID: SUBSCRIPTION_ID }))
      )
    ).toThrow(ProviderResponseMalformedError);
  });

  it("reads the end-to-end ID from the installment itself when the charge has none", () => {
    const endToEndId = "E00000000202610271200FAKE0000001";

    expect(pickWooviEndToEndId(parsed({ cobr: {}, endToEndId }))).toBe(
      endToEndId
    );
  });
});

describe("pickWooviSubscription", () => {
  it("a null pixRecurring shows no authorization and no journey", () => {
    const picked = pickWooviSubscription(
      parsed(subscriptionJson({ pixRecurring: null }))
    );

    expect(picked).toMatchObject({ authorization: null, journey: null });
  });
});

describe("mapWooviSubscriptionEvent", () => {
  const approved = (overrides: Partial<WooviSubscription>) =>
    mapWooviSubscriptionEvent({
      eventType: "PIX_AUTOMATIC_APPROVED",
      occurredAt: NOW,
      subscription: subscription({ authorization: "APPROVED", ...overrides }),
    });

  it("an approval of a subscription that is active starts the trial", () => {
    expect(approved({})).toHaveLength(1);
  });

  it("an approval of a subscription that is no longer active starts nothing", () => {
    expect(approved({ status: "COMPLETED" })).toEqual([]);
    expect(approved({ status: "EXPIRED" })).toEqual([]);
  });
});

describe("mapWooviInstallmentEvent", () => {
  const rejected = (overrides: Partial<WooviInstallment>) =>
    mapWooviInstallmentEvent({
      eventType: "PIX_AUTOMATIC_COBR_REJECTED",
      installment: installment({ charge: "REJECTED", ...overrides }),
      occurredAt: NOW,
      subscription: subscription(),
    });

  it("a rejected charge of an installment still open is a failed charge", () => {
    expect(rejected({ status: "ACTIVE" })).toHaveLength(1);
  });

  it("a rejected charge of a cancelled installment is no failure", () => {
    expect(rejected({ status: "CANCELED" })).toEqual([]);
  });

  it("a paid installment of 0.00 gives a charge with no amount", () => {
    const [event] = mapWooviInstallmentEvent({
      eventType: "PIX_AUTOMATIC_COBR_COMPLETED",
      installment: installment({ amount: "0.00" }),
      occurredAt: NOW,
      subscription: subscription(),
    });

    expect(event?.fact.type).toBe("charge_succeeded");
    expect(event?.fact).not.toHaveProperty("amount");
  });
});

describe("wooviAuthorizationForm", () => {
  it("counts only the rows of its own subscription", () => {
    const form = wooviAuthorizationForm(subscription(), [
      { ok: installment({ subscriptionId: OTHER_SUBSCRIPTION_ID }) },
      { malformed: true, subscriptionId: OTHER_SUBSCRIPTION_ID },
      { ok: installment() },
    ]);

    expect(form.installmentsByStatus).toEqual({ COMPLETED: 1 });
    expect(form.malformedInstallments).toBe(0);
  });
});

describe("refundableInstallment", () => {
  it("an installment charged today is the one in force", () => {
    const today = installment({ chargeOn: "2026-10-28" });

    expect(refundableInstallment([today], subscription(), NOW)).toBe(today);
  });
});
