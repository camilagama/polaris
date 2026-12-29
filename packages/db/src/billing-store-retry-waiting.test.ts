import { beforeEach, describe, expect, it, vi } from "vitest";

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

const { createBillingStore, isWaitingForLink } = await import(
  "./billing-store"
);

const NOW = new Date("2026-11-27T05:17:00.000Z");
const eventId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const chargeFailed = {
  occurredAt: "2026-11-27T05:01:00.000Z",
  type: "charge_failed",
};

/** One event due for the retry pass, of a subscription no store has. */
function dueEvent(input: { attempts: number; fact?: unknown }) {
  const incidents: unknown[] = [];
  mocks.poolQuery.mockResolvedValue({ rows: [{ id: eventId }] });
  mocks.clientQuery.mockImplementation((sql: string, values?: unknown[]) => {
    if (sql.includes("FOR UPDATE")) {
      return Promise.resolve({
        rows: [
          {
            attempts: input.attempts,
            fact: input.fact ?? chargeFailed,
            id: eventId,
            organization_id: null,
            provider: "asaas",
            provider_ref: "checkout-of-nobody",
            provider_subscription_id: null,
            status: input.attempts === 0 ? "received" : "failed",
          },
        ],
      });
    }
    if (sql.includes("record_billing_reference_incident")) {
      incidents.push(values?.[0]);
    }
    return Promise.resolve({ rows: [] });
  });
  return incidents;
}

async function retry() {
  const store = createBillingStore("postgres://gate:secret@127.0.0.1:1/none");
  const report = await store.retryPending(NOW);
  await store.close();
  return report;
}

describe("retryPending: an event waiting for the link is not a failure", () => {
  beforeEach(() => {
    mocks.clientQuery.mockReset();
    mocks.poolQuery.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it.each([1, 2, 3, 4])(
    "counts unknown_organization at attempt %i as waiting, not failed",
    async (attempt) => {
      const incidents = dueEvent({ attempts: attempt - 1 });

      await expect(retry()).resolves.toEqual({
        failed: 0,
        processed: 0,
        scanned: 1,
        unresolved: 0,
        waiting: 1,
      });
      expect(incidents).toEqual([]);
    }
  );

  it("counts the fifth attempt as failed, not waiting, and records the incident", async () => {
    const incidents = dueEvent({ attempts: 4 });

    await expect(retry()).resolves.toEqual({
      failed: 1,
      processed: 0,
      scanned: 1,
      unresolved: 0,
      waiting: 0,
    });
    expect(incidents).toEqual(["reference_unresolved"]);
  });

  // a redelivery processed between the pass's selection and the row's lock spends an attempt
  it("counts as failed an event read past its last attempt", async () => {
    dueEvent({ attempts: 5 });

    await expect(retry()).resolves.toMatchObject({ failed: 1, waiting: 0 });
  });

  it.each([1, 2, 3, 4, 5])(
    "counts a malformed fact (error) at attempt %i as failed",
    async (attempt) => {
      dueEvent({ attempts: attempt - 1, fact: { type: "payment_received" } });

      await expect(retry()).resolves.toMatchObject({ failed: 1, waiting: 0 });
    }
  );

  it.each([1, 2, 3, 4, 5])(
    "counts a reading that throws at attempt %i as failed",
    async (attempt) => {
      dueEvent({ attempts: attempt - 1 });
      mocks.clientQuery.mockImplementation((sql: string) =>
        sql.includes("FOR UPDATE")
          ? Promise.reject(new Error("database down"))
          : Promise.resolve({ rows: [] })
      );

      await expect(retry()).resolves.toMatchObject({ failed: 1, waiting: 0 });
    }
  );

  it("keeps the attempt number out of what processEvent answers", async () => {
    dueEvent({ attempts: 1 });
    const store = createBillingStore("postgres://gate:secret@127.0.0.1:1/none");

    await expect(store.processEvent(eventId, NOW)).resolves.toStrictEqual({
      eventId,
      organizationId: null,
      outcomeCode: "unknown_organization",
      status: "failed",
    });
    await store.close();
  });
});

describe("isWaitingForLink", () => {
  it.each([
    "error",
    "reference_mismatch",
    "trial_claim_missing",
    "not_applicable",
    null,
  ])("does not wait on outcome %s at any attempt", (outcomeCode) => {
    for (const attempts of [1, 2, 3, 4, 5]) {
      expect(isWaitingForLink({ attempts, outcomeCode })).toBe(false);
    }
  });

  it("does not wait when the attempt is not known", () => {
    expect(isWaitingForLink({ outcomeCode: "unknown_organization" })).toBe(
      false
    );
  });
});
