import { describe, expect, it } from "vitest";
import { recordDeletionLedgerEntry } from "./deletion-ledger";
import type { TenantRequestTransaction } from "./tenant-transaction";

describe("recordDeletionLedgerEntry quando o banco recusa", () => {
  it("devolve a recusa a quem apagou: o comando não segue como se o tombstone existisse", async () => {
    const refusal = new Error("new row violates row-level security policy");
    const transaction = {
      execute: () => Promise.reject(refusal),
    } as unknown as TenantRequestTransaction;

    await expect(
      recordDeletionLedgerEntry(transaction, {
        entityId: "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b",
        entityType: "customer",
        operation: "anonymize",
        organizationId: "organization-1",
      })
    ).rejects.toBe(refusal);
  });
});
