import { describe, expect, it, vi } from "vitest";
import type { FetchInit, FetchLike } from "../http";
import {
  type PrepareSubscriptionInput,
  ProviderResponseMalformedError,
} from "../provider-port";
import { createWooviPort } from "./port";
import {
  installmentJson,
  SUBSCRIPTION_ID,
  subscriptionJson,
} from "./test-fixtures";

const BASE_URL = "https://api.woovi-sandbox.com";
const KEY = "polaris-payer-0123456789abcdef0123456789abcdef";
const CPF = "52998224725";
const PAYER_NAME = "Pagadora de Teste";
const PAYER_EMAIL = "pagador.teste@example.com";
const NOW = new Date("2026-10-28T15:00:00.000Z");
const SUBSCRIPTION_PATH = `/api/v1/subscriptions/${encodeURIComponent(SUBSCRIPTION_ID)}`;

interface Call {
  body?: string;
  method: string;
  url: string;
}

function fakeWoovi(routes: Record<string, unknown>) {
  const calls: Call[] = [];
  const fetch: FetchLike = (url, init: FetchInit) => {
    const path = url.replace(BASE_URL, "");
    calls.push({
      method: init.method,
      url: path,
      ...(init.body === undefined ? {} : { body: init.body }),
    });
    const answer = routes[`${init.method} ${path}`];
    return Promise.resolve({
      status: answer === undefined ? 404 : 200,
      text: () => Promise.resolve(JSON.stringify(answer ?? {})),
    });
  };
  return { calls, fetch };
}

function portWith(fetch: FetchLike, refundEnabled = false) {
  return createWooviPort({
    appId: "fake-app-id-0123",
    baseUrl: BASE_URL,
    fetch,
    randomUuid: () => "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b",
    refundEnabled,
    timeoutMs: 5000,
  });
}

const input = (
  overrides: Partial<PrepareSubscriptionInput> = {}
): PrepareSubscriptionInput => ({
  amount: "24.90",
  cycleMonths: 1,
  firstChargeOn: "2026-11-03",
  payer: {
    customerKey: KEY,
    email: PAYER_EMAIL,
    name: PAYER_NAME,
    taxId: CPF,
  },
  trial: true,
  ...overrides,
});

const customerRoute = {
  [`GET /api/v1/customer/${KEY}`]: {
    customer: {
      correlationID: KEY,
      email: PAYER_EMAIL,
      name: PAYER_NAME,
      taxID: { taxID: CPF, type: "BR:CPF" },
    },
  },
};

function creating(subscription: Record<string, unknown>) {
  return fakeWoovi({
    ...customerRoute,
    "POST /api/v1/subscriptions": { subscription },
  });
}

describe("prepareSubscription: the request", () => {
  it("a 6-month cycle is SEMIANNUALLY, named semestral", async () => {
    const { calls, fetch } = creating(subscriptionJson());

    await portWith(fetch).prepareSubscription(input({ cycleMonths: 6 }));

    const post = calls.find((call) => call.method === "POST");
    expect(JSON.parse(post?.body ?? "")).toMatchObject({
      frequency: "SEMIANNUALLY",
      name: "Polaris Pro semestral",
    });
  });

  it("a date that is not on the calendar is a TypeError before any call", async () => {
    const { calls, fetch } = creating(subscriptionJson());

    await expect(
      portWith(fetch).prepareSubscription(
        input({ firstChargeOn: "2026-02-30" })
      )
    ).rejects.toThrow(TypeError);
    expect(calls).toEqual([]);
  });
});

describe("prepareSubscription: the answer", () => {
  const withPix = (emv: string) =>
    subscriptionJson({
      pixRecurring: { emv, journey: "ONLY_RECURRENCY" },
    });

  it("hands over an emv of 1024 characters and refuses one of 1025", async () => {
    const accepted = creating(withPix("0".repeat(1024)));
    const prepared = await portWith(accepted.fetch).prepareSubscription(
      input()
    );
    expect(prepared.handoff).toMatchObject({ emv: "0".repeat(1024) });

    const refused = creating(withPix("0".repeat(1025)));
    await expect(
      portWith(refused.fetch).prepareSubscription(input())
    ).rejects.toBeInstanceOf(ProviderResponseMalformedError);
  });

  it.each([
    ["a user name", "https://user@app.woovi.com/pay/x"],
    ["a password", "https://:secret@app.woovi.com/pay/x"],
  ])("a payment link with %s has no url", async (_name, paymentLink) => {
    const { fetch } = creating(subscriptionJson({ paymentLink }));

    const prepared = await portWith(fetch).prepareSubscription(input());

    expect(prepared.handoff).toMatchObject({ url: null });
  });

  it("hands over the link as the URL parser writes it", async () => {
    const { fetch } = creating(
      subscriptionJson({ paymentLink: "https://APP.woovi.com" })
    );

    const prepared = await portWith(fetch).prepareSubscription(input());

    expect(prepared.handoff).toMatchObject({ url: "https://app.woovi.com/" });
  });
});

describe("refundCurrentPeriod: the hook before the refund", () => {
  it("calls beforeRefund with the amount, before the refund is asked", async () => {
    const { calls, fetch } = fakeWoovi({
      [`GET ${SUBSCRIPTION_PATH}`]: { subscription: subscriptionJson() },
      [`GET ${SUBSCRIPTION_PATH}/installments?skip=0&limit=100`]: {
        installments: [installmentJson()],
      },
      "POST /api/v1/refund": { refund: {} },
    });
    const order: string[] = [];
    const beforeRefund = vi.fn(() => {
      order.push(
        calls.some((call) => call.url === "/api/v1/refund")
          ? "refund asked first"
          : "hook first"
      );
      return Promise.resolve();
    });

    await portWith(fetch, true).refundCurrentPeriod(
      SUBSCRIPTION_ID,
      NOW,
      null,
      "any_paid",
      { beforeRefund }
    );

    expect(order).toEqual(["hook first"]);
    expect(beforeRefund).toHaveBeenCalledExactlyOnceWith({ amount: "24.90" });
    expect(calls.some((call) => call.url === "/api/v1/refund")).toBe(true);
  });
});
