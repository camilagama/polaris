import { createBillingStore } from "@polaris/db/billing-store";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingProviderAdapter } from "../billing/provider-adapter";
import type { ServerEnv, WorkerBindings } from "../environment";
import { requestIdMiddleware } from "../middleware/request-id";
import { createBillingWebhookRoutes } from "./billing-webhooks";

const mocks = vi.hoisted(() => ({
  clientQuery: vi.fn(),
  poolQuery: vi.fn(),
}));

// `pg` is installed for packages/db only, so the mock names the entry that copy imports
vi.mock("../../../../../packages/db/node_modules/pg/esm/index.mjs", () => ({
  Pool: class {
    on() {
      return this;
    }
    query = mocks.poolQuery;
    connect() {
      return Promise.resolve({
        query: mocks.clientQuery,
        release: () => undefined,
      });
    }
    end() {
      return Promise.resolve();
    }
  },
}));

const eventId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const occurredAt = new Date("2026-11-27T05:01:00.000Z");

const adapter: BillingProviderAdapter = {
  parse: () => [
    {
      fact: { occurredAt, type: "charge_failed" },
      providerEventId: "evt-redelivered",
      providerRef: "checkout-of-nobody",
    },
  ],
  provider: "fake",
};

/** The real store over an event already stored that spent `attempts` tries with no store. */
async function redeliver(attempts: number) {
  mocks.poolQuery.mockImplementation((sql: string) =>
    Promise.resolve({
      // the insert conflicts with the stored row, which is then read back: a redelivery
      rows: sql.includes("INSERT INTO") ? [] : [{ id: eventId }],
    })
  );
  mocks.clientQuery.mockImplementation((sql: string) =>
    Promise.resolve({
      rows: sql.includes("FOR UPDATE")
        ? [
            {
              attempts,
              fact: {
                occurredAt: occurredAt.toISOString(),
                type: "charge_failed",
              },
              id: eventId,
              organization_id: null,
              provider: "fake",
              provider_ref: "checkout-of-nobody",
              provider_subscription_id: null,
              status: "failed",
            },
          ]
        : [],
    })
  );
  const background: Promise<unknown>[] = [];
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.route(
    "/",
    createBillingWebhookRoutes({
      adapters: { fake: adapter },
      createStore: createBillingStore,
      runInBackground: (promise) => {
        background.push(promise);
      },
    })
  );
  const response = await app.fetch(
    new Request("https://polaris.example.invalid/webhooks/billing/fake", {
      body: "{}",
      method: "POST",
    }),
    {
      BILLING_HYPERDRIVE: {
        connectionString: "postgres://gate:secret@127.0.0.1:1/none",
      },
    } as unknown as WorkerBindings
  );
  await Promise.all(background);
  return response;
}

let errors: ReturnType<typeof vi.spyOn>;
let warnings: ReturnType<typeof vi.spyOn>;

describe("a redelivery that exhausts the attempts with no store", () => {
  beforeEach(() => {
    mocks.clientQuery.mockReset();
    mocks.poolQuery.mockReset();
    errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    warnings = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const deferred = () =>
    expect.objectContaining({
      event: "billing_webhook_processing_deferred",
      eventId,
      outcomeCode: "unknown_organization",
    });

  it("logs the event as given up once, and answers as before", async () => {
    const response = await redeliver(4);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      duplicates: 1,
      received: 1,
    });
    expect(errors.mock.calls).toEqual([
      [
        expect.objectContaining({
          attempt: 5,
          event: "billing_webhook_unresolved_given_up",
          eventId,
          factType: "charge_failed",
          provider: "fake",
          reason: "attempts_exhausted",
        }),
      ],
    ]);
    expect(warnings).toHaveBeenCalledWith(deferred());
  });

  it("only warns while there is an attempt left", async () => {
    await redeliver(3);

    expect(errors).not.toHaveBeenCalled();
    expect(warnings).toHaveBeenCalledWith(deferred());
  });
});
