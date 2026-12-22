import type { BillingStore } from "@polaris/db/billing-store";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BillingProviderAdapter,
  UnresolvedBillingEvent,
} from "../billing/provider-adapter";
import type { ServerEnv, WorkerBindings } from "../environment";
import { requestIdMiddleware } from "../middleware/request-id";
import { createBillingWebhookRoutes } from "./billing-webhooks";

const MINUTE_MS = 60_000;
const clock = new Date("2026-10-19T12:00:00.000Z");

const unresolved = (
  providerEventId: string,
  offsetMs: number
): UnresolvedBillingEvent => ({
  eventType: "PAYMENT_CONFIRMED",
  kind: "unresolved",
  occurredAt: new Date(clock.getTime() + offsetMs),
  providerEventId,
  resourceId: `pay_${providerEventId}`,
});

function deliver(events: UnresolvedBillingEvent[]) {
  const adapter: BillingProviderAdapter = {
    parse: () => events,
    provider: "fake",
  };
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.route(
    "/",
    createBillingWebhookRoutes({
      adapters: { fake: adapter },
      createStore: () => ({}) as BillingStore,
      runInBackground: () => undefined,
    })
  );
  return app.fetch(
    new Request("https://polaris.example.invalid/webhooks/billing/fake", {
      body: "{}",
      method: "POST",
    }),
    {
      BILLING_HYPERDRIVE: {
        connectionString: "postgresql://billing.invalid/db",
      },
    } as unknown as WorkerBindings
  );
}

describe("a delivery that mixes a recent unresolved event with an old one", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: clock, toFake: ["Date"] });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    [
      "the recent one first",
      [unresolved("recent", 0), unresolved("old", -31 * MINUTE_MS)],
    ],
    [
      "the old one first",
      [unresolved("old", -31 * MINUTE_MS), unresolved("recent", 0)],
    ],
  ])(
    "is held for a retry when one event is still recent (%s)",
    async (_name, events) => {
      const response = await deliver(events);

      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        error: { code: "billing_resource_unresolved" },
      });
    }
  );
});
