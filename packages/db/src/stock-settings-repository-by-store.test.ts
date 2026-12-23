import { drizzle } from "drizzle-orm/pg-proxy";
import { describe, expect, it } from "vitest";
import {
  readStockSettings,
  saveStockSettings,
} from "./stock-settings-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

const OWN = "0199c2d0-0000-7000-8000-000000000001";
const OTHER = "0199c2d0-0000-7000-8000-000000000002";
const BY_STORE = /"organizations"\."id" = \$(\d+)/;
const NEW_THRESHOLD = /set "low_stock_threshold" = \$(\d+)/;

const identity = {
  capability: "organization:manage",
  organizationId: OWN,
  role: "owner",
  userId: "user-1",
} as TenantRequestIdentity;

/** Stored limits by store; reads and updates reach only the store the statement's condition names. */
function stores(own: number | null) {
  const limits = new Map<unknown, number | null>([
    [OWN, own],
    [OTHER, 40],
  ]);
  const database = drizzle((statement, params) => {
    if (statement.startsWith("insert into")) {
      return Promise.resolve({ rows: [] });
    }
    const store = params[Number(BY_STORE.exec(statement)?.[1]) - 1];
    if (!limits.has(store)) {
      return Promise.resolve({ rows: [] });
    }
    const change = NEW_THRESHOLD.exec(statement);
    if (change) {
      limits.set(store, params[Number(change[1]) - 1] as number | null);
    }
    return Promise.resolve({ rows: [[limits.get(store)]] });
  });
  return database as unknown as TenantRequestTransaction;
}

describe("the low-stock limit of the store of the session", () => {
  it("reads the limit the store has saved", async () => {
    const settings = await readStockSettings(stores(5), identity);

    expect(settings).toEqual({ lowStockThreshold: 5 });
  });

  it("saves a new limit and reads it back", async () => {
    const transaction = stores(5);

    const saved = await saveStockSettings(transaction, identity, {
      lowStockThreshold: 8,
    });

    expect(saved).toEqual({ changed: true, lowStockThreshold: 8 });
    expect(await readStockSettings(transaction, identity)).toEqual({
      lowStockThreshold: 8,
    });
  });
});
