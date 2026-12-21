import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  readStockSettings,
  saveStockSettings,
} from "./stock-settings-repository";
import {
  TenantAuthorizationError,
  type TenantRequestIdentity,
  type TenantRequestTransaction,
} from "./tenant-transaction";

const identity = {
  capability: "organization:manage",
  organizationId: randomUUID(),
  role: "owner",
  userId: "verified-session-user",
} as TenantRequestIdentity;

/** A transaction in which the store row is gone: the read finds nothing and the update changes nothing. */
function transactionWithoutStore(options: { updateFindsRow: boolean }) {
  const audit: unknown[] = [];
  const found = options.updateFindsRow
    ? [{ lowStockThreshold: 5 }]
    : ([] as unknown[]);
  const transaction = {
    insert: () => ({
      values: (value: unknown) => {
        audit.push(value);
        return Promise.resolve();
      },
    }),
    select: () => ({
      from: () => ({
        where: () => {
          const rows = Promise.resolve(found);
          return Object.assign(rows, { for: () => rows });
        },
      }),
    }),
    update: () => ({
      set: () => ({
        where: () => ({ returning: () => Promise.resolve([]) }),
      }),
    }),
  } as unknown as TenantRequestTransaction;
  return { audit, transaction };
}

function deniedAccess(error: unknown) {
  return (
    error instanceof TenantAuthorizationError &&
    error.code === "tenant_access_denied"
  );
}

describe("the stock settings repository when the store is not found", () => {
  it("answers tenant_access_denied on the read", async () => {
    const { transaction } = transactionWithoutStore({ updateFindsRow: false });
    await expect(readStockSettings(transaction, identity)).rejects.toSatisfy(
      deniedAccess
    );
  });

  it("answers tenant_access_denied on the save when the locked read finds no store", async () => {
    const { audit, transaction } = transactionWithoutStore({
      updateFindsRow: false,
    });
    await expect(
      saveStockSettings(transaction, identity, { lowStockThreshold: 3 })
    ).rejects.toSatisfy(deniedAccess);
    expect(audit).toEqual([]);
  });

  it("answers tenant_access_denied on the save when the store disappears before the update", async () => {
    const { audit, transaction } = transactionWithoutStore({
      updateFindsRow: true,
    });
    await expect(
      saveStockSettings(transaction, identity, { lowStockThreshold: 3 })
    ).rejects.toSatisfy(deniedAccess);
    expect(audit).toEqual([]);
  });
});
