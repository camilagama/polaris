import { describe, expect, it, vi } from "vitest";
import { parseProviderJson } from "../json";
import { ProviderNotFoundError } from "../provider-port";
import type { AsaasClient } from "./client";
import {
  CHECKOUT_ID,
  EVENT_ID,
  paymentJson,
  SUBSCRIPTION_ID,
  subscriptionJson,
  webhookBody,
} from "./test-fixtures";
import {
  asaasTokenMatches,
  readAsaasWebhook,
  resolveAsaasWebhook,
} from "./webhook";

const OTHER_SUBSCRIPTION_ID = "sub_fake0000000002";

function checkoutApi(options: {
  payments: Record<string, unknown>[];
  subscriptions: Record<string, unknown>[];
  paymentsNotFound?: boolean;
}) {
  const calls: string[] = [];
  const read = (value: unknown) => parseProviderJson(JSON.stringify(value));
  const client: AsaasClient = {
    cancelCheckout: vi.fn(),
    createCheckout: vi.fn(),
    deleteSubscription: vi.fn(),
    getPayment: vi.fn(),
    getSubscription: vi.fn(),
    listSubscriptionPayments: vi.fn((id: string) => {
      calls.push(`payments-of:${id}`);
      if (options.paymentsNotFound) {
        return Promise.reject(new ProviderNotFoundError());
      }
      return Promise.resolve(
        options.payments
          .filter((entry) => entry.subscription === id)
          .map((entry) => read(entry))
      );
    }),
    listSubscriptionsByCheckout: vi.fn(() =>
      Promise.resolve(options.subscriptions.map((entry) => read(entry)))
    ),
    refundPayment: vi.fn(),
  };
  return { calls, client };
}

const checkoutPaid = {
  checkout: { id: CHECKOUT_ID },
  dateCreated: "2026-10-26 10:00:00",
  event: "CHECKOUT_PAID",
  id: EVENT_ID,
};

const trialCharge = (subscription: string) =>
  paymentJson({
    confirmedDate: null,
    originalDueDate: "2026-10-26",
    status: "PENDING",
    subscription,
  });

const clock = new Date("2026-10-26T13:00:00.000Z");

async function resolveCheckout(api: ReturnType<typeof checkoutApi>) {
  const envelope = readAsaasWebhook(JSON.stringify(checkoutPaid), clock);
  if (!envelope) {
    throw new Error("expected a readable webhook");
  }
  return await resolveAsaasWebhook(api.client, envelope, clock);
}

describe("asaasTokenMatches: two accepted tokens", () => {
  it("accepts the current token while a different next token is also accepted", async () => {
    expect(
      await asaasTokenMatches("current-token-0001", [
        "current-token-0001",
        "next-token-0002",
      ])
    ).toBe(true);
  });

  it("refuses a token that matches neither of two accepted ones", async () => {
    expect(
      await asaasTokenMatches("other-token-0003", [
        "current-token-0001",
        "next-token-0002",
      ])
    ).toBe(false);
  });
});

describe("readAsaasWebhook: the shape of the time and of the event name is exact", () => {
  it("refuses a body time with anything after the seconds", () => {
    const text = JSON.stringify(
      webhookBody("PAYMENT_CONFIRMED", { dateCreated: "2026-10-26 09:15:00x" })
    );

    expect(readAsaasWebhook(text, clock)).toBeNull();
  });

  it("reads an event name of 64 characters and refuses one of 65", () => {
    const sixtyFour = `A${"B".repeat(63)}`;
    const read = (event: string) =>
      readAsaasWebhook(JSON.stringify(webhookBody("X", { event })), clock);

    expect(read(sixtyFour)?.eventType).toBe(sixtyFour);
    expect(read(`${sixtyFour}B`)).toBeNull();
  });

  it("cuts a body time down to now once it is more than 300000 ms ahead, to the millisecond", () => {
    const now = new Date("2026-10-26T12:00:00.999Z");
    const read = (dateCreated: string) =>
      readAsaasWebhook(
        JSON.stringify(webhookBody("PAYMENT_CONFIRMED", { dateCreated })),
        now
      );

    const over = read("2026-10-26 09:05:01");
    const within = read("2026-10-26 09:05:00");
    const exactly = readAsaasWebhook(
      JSON.stringify(
        webhookBody("PAYMENT_CONFIRMED", { dateCreated: "2026-10-26 09:05:00" })
      ),
      new Date("2026-10-26T12:00:00.000Z")
    );

    expect(exactly?.dateClamped).toBe(false);
    expect(over?.dateClamped).toBe(true);
    expect(over?.occurredAt).toEqual(now);
    expect(within?.dateClamped).toBe(false);
    expect(within?.occurredAt).toEqual(new Date("2026-10-26T12:05:00.000Z"));
  });
});

describe("resolveAsaasWebhook: CHECKOUT_PAID picks the live subscription and names what was missing", () => {
  it("reads the charges of the live subscription, not of a deleted one listed first", async () => {
    const api = checkoutApi({
      payments: [trialCharge(OTHER_SUBSCRIPTION_ID)],
      subscriptions: [
        subscriptionJson({ deleted: true, status: "INACTIVE" }),
        subscriptionJson({ id: OTHER_SUBSCRIPTION_ID }),
      ],
    });

    const result = await resolveCheckout(api);

    expect(api.calls).toEqual([`payments-of:${OTHER_SUBSCRIPTION_ID}`]);
    expect(result).toMatchObject([
      { providerSubscriptionId: OTHER_SUBSCRIPTION_ID },
    ]);
  });

  it("falls back to the first subscription when every one of them is deleted", async () => {
    const api = checkoutApi({
      payments: [trialCharge(SUBSCRIPTION_ID)],
      subscriptions: [subscriptionJson({ deleted: true, status: "INACTIVE" })],
    });

    const result = await resolveCheckout(api);

    expect(api.calls).toEqual([`payments-of:${SUBSCRIPTION_ID}`]);
    expect(result).toMatchObject([{ providerSubscriptionId: SUBSCRIPTION_ID }]);
  });

  it("names the subscription as the missing resource when its charges are not found", async () => {
    const api = checkoutApi({
      payments: [],
      paymentsNotFound: true,
      subscriptions: [subscriptionJson()],
    });

    const result = await resolveCheckout(api);

    expect(result).toMatchObject({
      kind: "unresolved",
      resourceId: SUBSCRIPTION_ID,
    });
  });
});
