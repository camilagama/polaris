import { describe, expect, it } from "vitest";
import { recordOutboxEvent } from "./event-outbox";
import type { TenantRequestTransaction } from "./tenant-transaction";

const EXPORT = "0199a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b";

describe("recordOutboxEvent quando o banco recusa", () => {
  it("devolve a recusa ao comando: ele não segue como se o evento existisse", async () => {
    const refusal = new Error("new row violates row-level security policy");
    const transaction = {
      execute: () => Promise.reject(refusal),
    } as unknown as TenantRequestTransaction;

    await expect(
      recordOutboxEvent(transaction, {
        event: { exportId: EXPORT },
        idempotencyKey: `data_export.requested:${EXPORT}`,
        organizationId: "organization-1",
        type: "data_export.requested",
      })
    ).rejects.toBe(refusal);
  });
});
