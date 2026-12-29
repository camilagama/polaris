import { createBillingStore } from "@polaris/db/billing-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runBillingMaintenance } from "./maintenance";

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

const now = new Date("2026-11-27T05:17:00.000Z");
const cleanSweep = {
  failed: 0,
  noticesRecorded: 0,
  scanned: 0,
  transitioned: 0,
};

/** The real retry pass over events of a subscription no store has, each after `attempts` tries. */
function maintenanceStore(
  attempts: number[],
  sweep: typeof cleanSweep = cleanSweep
) {
  const ids = attempts.map(
    (_, index) => `7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b${index}`
  );
  mocks.poolQuery.mockResolvedValue({ rows: ids.map((id) => ({ id })) });
  mocks.clientQuery.mockImplementation((sql: string, values?: string[]) =>
    Promise.resolve({
      rows: sql.includes("FOR UPDATE")
        ? [
            {
              attempts: attempts[ids.indexOf(values?.[0] ?? "")],
              fact: {
                occurredAt: "2026-11-27T05:01:00.000Z",
                type: "charge_failed",
              },
              id: values?.[0],
              organization_id: null,
              provider: "asaas",
              provider_ref: "checkout-of-nobody",
              provider_subscription_id: null,
              status: "failed",
            },
          ]
        : [],
    })
  );
  const store = createBillingStore("postgres://gate:secret@127.0.0.1:1/none");
  return { ...store, sweepDue: () => Promise.resolve(sweep) };
}

describe("the hourly billing maintenance with an event waiting for its link", () => {
  let logged: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.clientQuery.mockReset();
    mocks.poolQuery.mockReset();
    logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    logged.mockRestore();
  });

  it("completes, and the report says what is waiting", async () => {
    await expect(
      runBillingMaintenance(maintenanceStore([1]), now)
    ).resolves.toEqual({
      retry: {
        failed: 0,
        processed: 0,
        scanned: 1,
        unresolved: 0,
        waiting: 1,
      },
      sweep: cleanSweep,
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it("is incomplete when another event is at its last attempt, and logs both counts", async () => {
    await expect(
      runBillingMaintenance(maintenanceStore([1, 4]), now)
    ).rejects.toThrow("billing_maintenance_incomplete");

    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "billing_maintenance_incomplete",
        retry: expect.objectContaining({ failed: 1, waiting: 1 }),
      })
    );
  });

  it("is incomplete when the sweep failed, and still logs what is waiting", async () => {
    await expect(
      runBillingMaintenance(
        maintenanceStore([2], { ...cleanSweep, failed: 1 }),
        now
      )
    ).rejects.toThrow("billing_maintenance_incomplete");

    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({
        retry: expect.objectContaining({ failed: 0, waiting: 1 }),
      })
    );
  });
});
