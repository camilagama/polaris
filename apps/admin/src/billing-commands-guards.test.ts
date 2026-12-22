import { describe, expect, it, vi } from "vitest";
import {
  type BillingCommandPorts,
  grantEntitlementCommand,
  revokeEntitlementCommand,
} from "./billing-commands";

const principalId = "0199a0a0-0000-7000-8000-000000000001";
const caseId = "0199a0a0-0000-7000-8000-0000000000c1";
const grantId = "0199a0a0-0000-7000-8000-0000000000e1";
const now = new Date("2026-10-16T12:00:00.000Z");
const command = {
  hours: 24,
  key: "variants.active.max",
  reason: "Compensação",
  value: 200,
};

function ports(overrides: Partial<BillingCommandPorts> = {}) {
  const value: BillingCommandPorts = {
    audit: vi.fn(() => Promise.resolve("org-1")),
    find: vi.fn(() => Promise.resolve(null)),
    grant: vi.fn(() => Promise.resolve({ created: true, id: grantId })),
    newId: () => grantId,
    revoke: vi.fn(() => Promise.resolve({ revoked: true })),
    ...overrides,
  };
  return value;
}

describe("granting", () => {
  it("names the reason as what was refused when it carries a control character", async () => {
    await expect(
      grantEntitlementCommand(
        ports(),
        principalId,
        caseId,
        { ...command, reason: "a\u001bb" },
        now
      )
    ).rejects.toMatchObject({ code: "invalid_reason" });
  });

  it("gives nothing when the audit cannot say which store the case is of", async () => {
    const p = ports({ audit: vi.fn(() => Promise.resolve(null)) });
    await expect(
      grantEntitlementCommand(p, principalId, caseId, command, now)
    ).rejects.toThrow("case_organization_unavailable");
    expect(p.grant).not.toHaveBeenCalled();
  });

  it("writes the outcome with the key that was granted", async () => {
    const p = ports();
    await grantEntitlementCommand(p, principalId, caseId, command, now);
    expect(p.audit).toHaveBeenNthCalledWith(
      2,
      principalId,
      caseId,
      "billing.entitlement_granted",
      grantId,
      "key=variants.active.max"
    );
  });
});

describe("revoking", () => {
  it("writes the request and the outcome with the grant that was ended", async () => {
    const p = ports();
    await revokeEntitlementCommand(p, principalId, caseId, grantId);
    expect(vi.mocked(p.audit).mock.calls).toEqual([
      [
        principalId,
        caseId,
        "billing.entitlement_revoke_requested",
        grantId,
        null,
      ],
      [principalId, caseId, "billing.entitlement_revoked", grantId, null],
    ]);
  });

  it("ends nothing when the audit cannot say which store the case is of", async () => {
    const p = ports({ audit: vi.fn(() => Promise.resolve(null)) });
    await expect(
      revokeEntitlementCommand(p, principalId, caseId, grantId)
    ).rejects.toThrow("case_organization_unavailable");
    expect(p.revoke).not.toHaveBeenCalled();
  });
});
