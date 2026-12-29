import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  clientQuery: vi.fn(),
  poolQuery: vi.fn(),
}));

vi.mock("pg", () => ({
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

const { createBillingStore } = await import("./billing-store");

const NOW = new Date("2026-11-27T05:17:00.000Z");
const GIVEN_UP = "billing_webhook_unresolved_given_up";
const eventId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const organizationId = "0b7d1a52-3a86-4a51-9d0e-9f3c6a1b2c3d";
const chargeFailed = {
  occurredAt: "2026-11-27T05:01:00.000Z",
  type: "charge_failed",
};
/** The record of the store the event names: no subscription linked unless the test says so. */
const unlinkedRecord = {
  access_ends_at: null,
  cancel_at_period_end: false,
  cycle_months: null,
  last_fact_at: null,
  organization_id: organizationId,
  over_limit_since: null,
  pending_cycle_months: null,
  provider: null,
  provider_ref: null,
  provider_subscription_id: null,
  revoked_cancel_at_period_end: false,
  revoked_cycle_months: null,
  revoked_reason: null,
  revoked_through: null,
  state: "free",
  trial_started_at: null,
};

interface Scenario {
  attempts: number;
  commitFails?: boolean;
  fact?: unknown;
  organizationId?: string;
  record?: Partial<Record<keyof typeof unlinkedRecord, unknown>>;
}

let logged: ReturnType<typeof vi.spyOn>;
/** The order of what reached the database and the log. */
let timeline: string[];

/** One stored event, due for the retry pass, that has already spent `attempts` tries. */
function storedEvent(input: Scenario) {
  let { attempts } = input;
  let commitFails = input.commitFails ?? false;
  mocks.poolQuery.mockResolvedValue({ rows: [{ id: eventId }] });
  mocks.clientQuery.mockImplementation((sql: string, values?: unknown[]) => {
    if (sql === "COMMIT") {
      if (commitFails) {
        // only the processing transaction fails: the one that records the failure goes through
        commitFails = false;
        return Promise.reject(new Error("commit lost"));
      }
      timeline.push("COMMIT");
    }
    if (sql.includes("FROM public.billing_events WHERE id = $1 FOR UPDATE")) {
      return Promise.resolve({
        rows: [
          {
            attempts,
            fact: input.fact ?? chargeFailed,
            id: eventId,
            organization_id: input.organizationId ?? null,
            provider: "asaas",
            provider_ref: "checkout-of-nobody",
            provider_subscription_id: null,
            status: attempts === 0 ? "received" : "failed",
          },
        ],
      });
    }
    if (
      sql.includes("FROM public.organization_billing WHERE organization_id")
    ) {
      return Promise.resolve({
        rows: [{ ...unlinkedRecord, ...input.record }],
      });
    }
    if (sql.includes("organization_exceeds_free_limits")) {
      return Promise.resolve({ rows: [{ exceeds: false }] });
    }
    if (sql.includes("UPDATE public.billing_events SET")) {
      // `finishEvent` writes the number; the failure recorded on its own adds one
      attempts = typeof values?.[6] === "number" ? values[6] : attempts + 1;
    }
    return Promise.resolve({ rowCount: 0, rows: [] });
  });
}

const newStore = () =>
  createBillingStore("postgres://gate:secret@127.0.0.1:1/none");

const records = () =>
  logged.mock.calls
    .map(([entry]: unknown[]) => entry as Record<string, unknown>)
    .filter((entry: Record<string, unknown>) => entry.event === GIVEN_UP);

const paths = [
  [
    "the hourly retry pass",
    (store: ReturnType<typeof newStore>) => store.retryPending(NOW),
  ],
  [
    "a redelivery (processEvent)",
    (store: ReturnType<typeof newStore>) => store.processEvent(eventId, NOW),
  ],
] as const;

beforeEach(() => {
  mocks.clientQuery.mockReset();
  mocks.poolQuery.mockReset();
  timeline = [];
  logged = vi.spyOn(console, "error").mockImplementation((entry: unknown) => {
    timeline.push(String((entry as { event?: unknown }).event));
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(paths)("an event given up with no store, by %s", (_path, run) => {
  it("is logged once at the fifth attempt, with IDs and codes only, after the commit", async () => {
    storedEvent({ attempts: 4 });

    await run(newStore());

    expect(records()).toHaveLength(1);
    const [record] = records();
    expect(record).toMatchObject({
      attempt: 5,
      eventId,
      factType: "charge_failed",
      level: "error",
      provider: "asaas",
      reason: "attempts_exhausted",
    });
    expect(record).not.toHaveProperty("ignoredFields");
    expect(record).not.toHaveProperty("organizationId");
    expect(JSON.stringify(record)).not.toContain("checkout-of-nobody");
    expect(timeline).toEqual(["COMMIT", GIVEN_UP]);
  });

  it("is logged when the store is named but never linked the subscription", async () => {
    storedEvent({ attempts: 4, organizationId });

    await run(newStore());

    expect(records()).toHaveLength(1);
  });

  it.each([1, 2, 3, 4])("logs nothing at attempt %i", async (attempt) => {
    storedEvent({ attempts: attempt - 1 });

    await run(newStore());

    expect(records()).toEqual([]);
  });

  it("logs nothing for an event read past its last attempt", async () => {
    storedEvent({ attempts: 5 });

    await run(newStore());

    expect(records()).toEqual([]);
  });

  it.each([
    [
      "applied",
      {
        fact: {
          cycleMonths: 1,
          occurredAt: "2026-11-27T05:01:00.000Z",
          periodEndsAt: "2026-12-27T05:01:00.000Z",
          type: "charge_succeeded",
        },
        organizationId,
        record: { provider: "asaas", provider_ref: "checkout-of-nobody" },
      },
      null,
      "applied",
    ],
    [
      "a reference mismatch",
      {
        organizationId,
        record: { provider: "asaas", provider_ref: "another-checkout" },
      },
      "reference_mismatch",
      "ignored",
    ],
    [
      "a malformed fact",
      { fact: { type: "payment_received" } },
      "error",
      "failed",
    ],
  ] as const)(
    "logs nothing when the fifth attempt ends as %s",
    async (_name, scenario, outcomeCode, status) => {
      storedEvent({ attempts: 4, ...scenario });
      const store = newStore();

      await run(store);

      expect(records()).toEqual([]);
      const written = mocks.clientQuery.mock.calls.find(([sql]) =>
        String(sql).includes("UPDATE public.billing_events SET")
      );
      expect(written?.[1]?.slice(2, 4)).toEqual([status, outcomeCode]);
      expect(written?.[1]?.[6]).toBe(5);
    }
  );

  it("logs nothing when the fifth attempt does not commit", async () => {
    storedEvent({ attempts: 4, commitFails: true });

    await run(newStore()).catch(() => undefined);

    expect(records()).toEqual([]);
  });
});

describe("the same event delivered again", () => {
  it("is logged only by the attempt that exhausted the limit", async () => {
    storedEvent({ attempts: 4 });
    const store = newStore();

    await store.processEvent(eventId, NOW);
    await store.processEvent(eventId, NOW);
    await store.retryPending(NOW);

    expect(records()).toHaveLength(1);
  });

  it("keeps the log's fields out of what processEvent answers", async () => {
    storedEvent({ attempts: 4 });

    await expect(newStore().processEvent(eventId, NOW)).resolves.toStrictEqual({
      eventId,
      organizationId: null,
      outcomeCode: "unknown_organization",
      status: "failed",
    });
  });
});
