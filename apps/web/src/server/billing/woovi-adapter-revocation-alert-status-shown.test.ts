import type { FetchLike } from "@polaris/billing/http";
import { logger } from "@polaris/observability/logger";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { WorkerBindings } from "../environment";
import { createWooviAdapter } from "./woovi-adapter";

const APP_ID = "fake-app-id";
const SUBSCRIPTION_ID = btoa("PaymentSubscription:6a1b2c3d4e5f60718293a4b5");
const SUBSCRIPTION_LOG_ID = "PaymentSubscription:6a1b2c3d4e5f60718293a4b5";
const SUBSCRIPTION_PATH = `/api/v1/subscriptions/${encodeURIComponent(SUBSCRIPTION_ID)}`;
const encoder = new TextEncoder();

let publicKey = "";
let privateKey: CryptoKey;

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    {
      hash: "SHA-256",
      modulusLength: 1024,
      name: "RSASSA-PKCS1-v1_5",
      publicExponent: new Uint8Array([1, 0, 1]),
    },
    true,
    ["sign", "verify"]
  );
  ({ privateKey } = pair);
  const spki = new Uint8Array(
    await crypto.subtle.exportKey("spki", pair.publicKey)
  );
  publicKey = btoa(String.fromCharCode(...spki));
});

afterEach(() => {
  vi.restoreAllMocks();
});

function subscriptionShowing(pixStatus: string | undefined) {
  return {
    correlationID: "sub-corr-fake-0001",
    customer: {
      correlationID: "cust-fake-0001",
      email: "pagador.teste@example.com",
      name: "Pagadora de Teste",
      taxID: { taxID: "52998224725", type: "BR:CPF" },
    },
    dayGenerateCharge: 27,
    frequency: "MONTHLY",
    globalID: SUBSCRIPTION_ID,
    name: "Polaris Pro mensal",
    paymentLink: "https://woovi-sandbox.com/pay/fake-link-0001",
    pixRecurring: {
      journey: "ONLY_RECURRENCY",
      recurrencyId: "RN0000000020261020FAKE000001",
      ...(pixStatus === undefined ? {} : { status: pixStatus }),
    },
    status: "ACTIVE",
    type: "PIX_RECURRING",
    value: 2490,
  };
}

async function parseRejection(pixStatus: string | undefined) {
  const rawBody = JSON.stringify({
    event: "PIX_AUTOMATIC_REJECTED",
    globalID: SUBSCRIPTION_ID,
  });
  const signature = btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.sign(
          "RSASSA-PKCS1-v1_5",
          privateKey,
          encoder.encode(rawBody)
        )
      )
    )
  );
  const fetchApi: FetchLike = (url) => {
    expect(new URL(url).pathname).toBe(SUBSCRIPTION_PATH);
    return Promise.resolve({
      status: 200,
      text: () =>
        Promise.resolve(
          JSON.stringify({ subscription: subscriptionShowing(pixStatus) })
        ),
    });
  };
  const logs = {
    error: vi.spyOn(logger, "error").mockImplementation(() => undefined),
    info: vi.spyOn(logger, "info").mockImplementation(() => undefined),
    warn: vi.spyOn(logger, "warn").mockImplementation(() => undefined),
  };
  const events = await createWooviAdapter({ fetch: fetchApi }).parse({
    bindings: {
      WOOVI_APP_ID: APP_ID,
      WOOVI_BASE_URL: "https://api.woovi-sandbox.com",
      WOOVI_WEBHOOK_PUBLIC_KEYS: publicKey,
    } as unknown as WorkerBindings,
    headers: new Headers({ "x-webhook-signature": signature }),
    rawBody,
  });
  return { events, logs };
}

describe("the revocation alert of a Woovi rejection", () => {
  it("is not raised when the read back shows an authorization status the event does not turn into a fact", async () => {
    const { events, logs } = await parseRejection("CREATED");

    expect(events).toEqual([]);
    expect(logs.error).toHaveBeenCalledWith("billing_webhook_state_not_shown", {
      eventType: "PIX_AUTOMATIC_REJECTED",
      journey: "ONLY_RECURRENCY",
      pixStatus: "CREATED",
      provider: "woovi",
      resourceId: SUBSCRIPTION_LOG_ID,
      subscriptionStatus: "ACTIVE",
    });
    expect(logs.error).not.toHaveBeenCalledWith(
      "billing_woovi_revocation_not_shown",
      expect.anything()
    );
  });

  it("is raised, as the control, when the read back shows no status at all", async () => {
    const { logs } = await parseRejection(undefined);

    expect(logs.error).toHaveBeenCalledWith(
      "billing_woovi_revocation_not_shown",
      {
        eventType: "PIX_AUTOMATIC_REJECTED",
        provider: "woovi",
        resourceId: SUBSCRIPTION_LOG_ID,
      }
    );
  });
});
