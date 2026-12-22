import type { BillingStore } from "@polaris/db/billing-store";
import { logger } from "@polaris/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runUnclaimedTrialSettlement } from "./maintenance";

const now = new Date("2026-10-14T12:00:00.000Z");

const bindings = {
  ASAAS_API_KEY: "$aact_hmlg_fake",
  ASAAS_BASE_URL: "https://api-sandbox.asaas.com/v3",
  BETTER_AUTH_BASE_URL: "https://app.example.test",
};

const checkoutId = "c6d42a6f-0000-4000-8000-000000000001";
const subscriptionPath = /subscriptions\/(sub_\w+)(\/payments)?/;

/** How long the provider takes to answer one request; `null` is never. */
type Delay = number | null;

interface ProviderRequest {
  method: string;
  subscriptionId: string;
}

/**
 * Stands for Asaas behind the real port and client, so the deadline is the one
 * the requests really carry: a request only ends by its answer or its signal.
 */
function provider(
  delayOf: (request: ProviderRequest) => Delay,
  deleted: () => boolean = () => false
) {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    (url: string, init: { method: string; signal: AbortSignal }) => {
      const { pathname } = new URL(url);
      const [, subscriptionId = "", payments] =
        pathname.match(subscriptionPath) ?? [];
      requests.push(
        `${init.method} ${subscriptionId}${payments === undefined ? "" : "/payments"}`
      );
      const body =
        payments === undefined
          ? {
              checkoutSession: checkoutId,
              cycle: "MONTHLY",
              deleted: deleted(),
              id: subscriptionId,
              status: "ACTIVE",
            }
          : { data: [], hasMore: false };
      const delay = delayOf({ method: init.method, subscriptionId });
      return new Promise((resolve, reject) => {
        init.signal.throwIfAborted();
        init.signal.addEventListener("abort", () => reject(init.signal.reason));
        if (delay !== null) {
          setTimeout(
            () =>
              resolve({
                status: 200,
                text: () => Promise.resolve(JSON.stringify(body)),
              }),
            delay
          );
        }
      });
    }
  );
  return requests;
}

/**
 * The store keeps the transaction open for as long as `cancel` runs: what it
 * measures is how long each organization's rows stay locked by the provider.
 */
function trialStore(...subscriptionIds: string[]) {
  const held: { milliseconds: number; result: string; store: string }[] = [];
  const fake: Pick<
    BillingStore,
    "listUnclaimedTrials" | "settleUnclaimedTrial"
  > = {
    listUnclaimedTrials: () =>
      Promise.resolve(
        subscriptionIds.map((subscriptionId) => ({
          eventId: `event-${subscriptionId}`,
          organizationId: `organization-${subscriptionId}`,
          provider: "asaas",
          providerRef: checkoutId,
          providerSubscriptionId: subscriptionId,
        }))
      ),
    settleUnclaimedTrial: async (eventId, cancel) => {
      const startedAt = performance.now();
      const subscriptionId = eventId.replace("event-", "");
      const measured = (result: string) =>
        held.push({
          milliseconds: performance.now() - startedAt,
          result,
          store: subscriptionId,
        });
      try {
        const result = await cancel({
          eventId,
          organizationId: `organization-${subscriptionId}`,
          provider: "asaas",
          providerRef: checkoutId,
          providerSubscriptionId: subscriptionId,
        });
        measured(result);
        return result === "paid" ? "left_paid" : "cancelled";
      } catch (error: unknown) {
        measured("cut");
        throw error;
      }
    },
  };
  return { held, store: fake };
}

/** Runs one hourly pass to its end and returns what it was rejected with, if it was. */
async function pass(store: ReturnType<typeof trialStore>["store"]) {
  const run = runUnclaimedTrialSettlement(bindings, store, now).then(
    () => null,
    (error: Error) => error.message
  );
  await vi.advanceTimersByTimeAsync(120_000);
  return await run;
}

beforeEach(() => {
  vi.useFakeTimers({
    now,
    toFake: ["Date", "setTimeout", "clearTimeout", "performance"],
  });
  // the native timer of `AbortSignal.timeout` does not follow the fake clock
  vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
    const controller = new AbortController();
    setTimeout(
      () => controller.abort(new DOMException("timed out", "TimeoutError")),
      milliseconds
    );
    return controller.signal;
  });
  vi.spyOn(logger, "error").mockImplementation(() => undefined);
  vi.spyOn(logger, "warn").mockImplementation(() => undefined);
  vi.spyOn(logger, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("o prazo de 10 s por loja na liquidação dos testes sem reserva", () => {
  it("corta em 10 s a loja cujo provedor para de responder e tenta a seguinte com prazo novo", async () => {
    // the first store is answered once and then never again; the second takes 8 s in four requests
    const requests = provider(({ subscriptionId }) => {
      if (subscriptionId === "sub_second") {
        return 2000;
      }
      return requests.length === 1 ? 4000 : null;
    });
    const trials = trialStore("sub_first", "sub_second");

    const failure = await pass(trials.store);

    expect(trials.held).toEqual([
      { milliseconds: 10_000, result: "cut", store: "sub_first" },
      { milliseconds: 8000, result: "cancelled", store: "sub_second" },
    ]);
    expect(requests).toContain("DELETE sub_second");
    expect(failure).toBe("billing_unclaimed_trials_incomplete");
    expect(logger.error).toHaveBeenCalledWith(
      "billing_unclaimed_trials_incomplete",
      { cancelled: 1, failed: 1, leftPaid: 0, scanned: 2 }
    );
  });

  it("conta a soma dos pedidos: nenhum deles estoura o próprio prazo e a loja é cortada mesmo assim", async () => {
    const requests = provider(() => 4000);
    const trials = trialStore("sub_first", "sub_second");

    await pass(trials.store);

    expect(trials.held).toEqual([
      { milliseconds: 10_000, result: "cut", store: "sub_first" },
      { milliseconds: 10_000, result: "cut", store: "sub_second" },
    ]);
    // the third request is the one cut: nothing is deleted after the deadline
    expect(requests.filter((entry) => entry.startsWith("DELETE"))).toEqual([]);
    expect(requests).toHaveLength(6);
  });

  it("deixa o evento para a passada seguinte, que conta a assinatura já cancelada como cancelada", async () => {
    let deletedAtTheProvider = false;
    provider(
      ({ method }) => {
        if (method !== "DELETE") {
          return 1000;
        }
        // the provider cancels, and its answer never arrives
        deletedAtTheProvider = true;
        return null;
      },
      () => deletedAtTheProvider
    );
    const trials = trialStore("sub_first");

    const first = await pass(trials.store);
    const second = await pass(trials.store);

    expect(first).toBe("billing_unclaimed_trials_incomplete");
    expect(second).toBeNull();
    // cut by the store's deadline at 10 s, before the DELETE's own 8 s would end at 11 s
    expect(trials.held).toEqual([
      { milliseconds: 10_000, result: "cut", store: "sub_first" },
      { milliseconds: 3000, result: "cancelled", store: "sub_first" },
    ]);
  });
});
