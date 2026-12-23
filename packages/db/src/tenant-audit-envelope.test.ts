import { describe, expect, it, vi } from "vitest";
import { tenantAuditEvents } from "./schema/tenant-audit";
import {
  recordBillingRequestAudit,
  recordTenantAuditEvent,
  TenantAuditEventError,
  type TenantAuditIdentity,
} from "./tenant-audit";
import type { TenantRequestTransaction } from "./tenant-transaction";

const identity: TenantAuditIdentity = {
  organizationId: "organization-1",
  userId: "user-1",
};
const entityId = "00000000-0000-4000-8000-000000000002";

function fakeTransaction() {
  const onConflictDoNothing = vi.fn(async () => undefined);
  const values = vi.fn((_row: Record<string, unknown>) => ({
    onConflictDoNothing,
  }));
  const insert = vi.fn((_table: unknown) => ({ values }));
  const transaction = { insert } as unknown as TenantRequestTransaction;
  return { insert, onConflictDoNothing, transaction, values };
}

describe("recordTenantAuditEvent without a request", () => {
  it.each([
    ["null", { requestId: null }],
    ["left out", {}],
  ])(
    "writes the event with no request ID when it is %s",
    async (_case, request) => {
      const { transaction, values } = fakeTransaction();

      await recordTenantAuditEvent(transaction, identity, {
        entityId,
        entityType: "goal",
        eventType: "organization.created",
        ...request,
      });

      expect(values).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ requestId: null })
      );
    }
  );
});

describe("recordBillingRequestAudit", () => {
  it("writes the owner's request under the request ID in lower case, and a repeat is not an error", async () => {
    const { insert, onConflictDoNothing, transaction, values } =
      fakeTransaction();

    await recordBillingRequestAudit(transaction, identity, {
      eventType: "billing.refund_requested",
      requestId: "ABCDEF00-0000-4000-8000-000000000001",
    });

    expect(insert).toHaveBeenCalledExactlyOnceWith(tenantAuditEvents);
    expect(values).toHaveBeenCalledExactlyOnceWith({
      actorUserId: "user-1",
      entityId: "abcdef00-0000-4000-8000-000000000001",
      entityType: "billing_request",
      eventType: "billing.refund_requested",
      organizationId: "organization-1",
    });
    expect(onConflictDoNothing).toHaveBeenCalledOnce();
  });

  it("refuses a request ID that is not a UUID instead of leaving the request unaudited in silence", async () => {
    const { insert, transaction } = fakeTransaction();

    await expect(
      recordBillingRequestAudit(transaction, identity, {
        eventType: "billing.refund_requested",
        requestId: "request-1",
      })
    ).rejects.toBeInstanceOf(TenantAuditEventError);
    expect(insert).not.toHaveBeenCalled();
  });
});
