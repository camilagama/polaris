import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  isTenantAuditEventType,
  tenantAuditEventClassOf,
} from "@polaris/domain/privacy/tenant-audit-events";
import { describe, expect, it } from "vitest";
import {
  InvalidStockSettingsError,
  readStockSettings,
  saveStockSettings,
} from "./stock-settings-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

const organizationId = randomUUID();
const identity = {
  capability: "organization:manage",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
} as TenantRequestIdentity;

/** A transaction that holds one stored limit and records what is written and audited. */
function fakeTransaction(stored: number | null) {
  const state = {
    audit: [] as unknown[],
    locks: [] as string[],
    stored,
    updates: 0,
  };
  const transaction = {
    insert: () => ({
      values: (value: unknown) => {
        state.audit.push(value);
        return Promise.resolve();
      },
    }),
    select: () => ({
      from: () => ({
        where: () => {
          const rows = Promise.resolve([{ lowStockThreshold: state.stored }]);
          return Object.assign(rows, {
            for: (strength: string) => {
              state.locks.push(strength);
              return rows;
            },
          });
        },
      }),
    }),
    update: () => ({
      set: (values: { lowStockThreshold: number | null }) => ({
        where: () => ({
          returning: () => {
            state.updates += 1;
            state.stored = values.lowStockThreshold;
            return Promise.resolve([{ lowStockThreshold: state.stored }]);
          },
        }),
      }),
    }),
  } as unknown as TenantRequestTransaction;
  return { state, transaction };
}

const COLUMN_WITH_DEFAULT = /low_stock_threshold"? integer[^;]*default/i;

describe("the stock settings repository", () => {
  it("reads null for a store that never set the limit", async () => {
    const { transaction } = fakeTransaction(null);
    expect(await readStockSettings(transaction, identity)).toEqual({
      lowStockThreshold: null,
    });
  });

  it.each([null, 1, 9999])("saves %s and audits the change", async (value) => {
    const { state, transaction } = fakeTransaction(value === null ? 5 : null);
    const requestId = randomUUID();
    const result = await saveStockSettings(transaction, identity, {
      lowStockThreshold: value,
      requestId,
    });
    expect(result).toEqual({ changed: true, lowStockThreshold: value });
    expect(state.audit).toEqual([
      expect.objectContaining({
        actorUserId: identity.userId,
        entityId: organizationId,
        entityType: "organization",
        eventType: "stock_alert.threshold_changed",
        organizationId,
        requestId,
      }),
    ]);
  });

  it("locks the row before it compares with what is stored", async () => {
    const { state, transaction } = fakeTransaction(2);
    await saveStockSettings(transaction, identity, { lowStockThreshold: 6 });
    expect(state.locks).toEqual(["no key update"]);
  });

  it("writes and audits nothing when the value is the stored one", async () => {
    const { state, transaction } = fakeTransaction(7);
    const result = await saveStockSettings(transaction, identity, {
      lowStockThreshold: 7,
    });
    expect(result).toEqual({ changed: false, lowStockThreshold: 7 });
    expect(state.updates).toBe(0);
    expect(state.audit).toEqual([]);
  });

  it.each([0, 10_000, -1, 1.5, "abc", Number.NaN, undefined])(
    "refuses %s before touching the database",
    async (value) => {
      const { state, transaction } = fakeTransaction(null);
      await expect(
        saveStockSettings(transaction, identity, {
          lowStockThreshold: value as number,
        })
      ).rejects.toBeInstanceOf(InvalidStockSettingsError);
      expect(state.updates).toBe(0);
      expect(state.audit).toEqual([]);
    }
  );
});

describe("the audit event of the low-stock limit", () => {
  it("is registered as operational, with no personal data in its name", () => {
    expect(isTenantAuditEventType("stock_alert.threshold_changed")).toBe(true);
    expect(tenantAuditEventClassOf("stock_alert.threshold_changed")).toBe(
      "operational"
    );
  });

  it("is in the CHECK of the migration that creates the column", () => {
    const migration = readFileSync(
      new URL("../drizzle/0142_limite_de_estoque_baixo.sql", import.meta.url),
      "utf8"
    );
    expect(migration).toContain("'stock_alert.threshold_changed'");
    expect(migration).toContain('ADD COLUMN "low_stock_threshold" integer;');
    expect(migration).not.toMatch(COLUMN_WITH_DEFAULT);
  });
});
