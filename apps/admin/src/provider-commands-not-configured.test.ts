import { ProviderNotConfiguredError } from "@polaris/billing/provider-port";
import { describe, expect, it, vi } from "vitest";
import {
  cancelRenewalCommand,
  type ProviderCommandPorts,
  refundCommand,
} from "./provider-commands";

const principalId = "0199a0a0-0000-7000-8000-000000000001";
const caseId = "0199a0a0-0000-7000-8000-0000000000c1";
const commandId = "0199a0a0-0000-7000-8000-0000000000d1";

function ports(): ProviderCommandPorts {
  const missing = () => Promise.reject(new ProviderNotConfiguredError());
  return {
    audit: vi.fn(() => Promise.resolve("org-1")),
    cancelRenewal: vi.fn(missing),
    refund: vi.fn(missing),
    report: vi.fn(),
  };
}

describe("a provider this deployment has no settings for", () => {
  it("is not an unknown outcome of a cancellation: the error goes up", async () => {
    const p = ports();
    await expect(
      cancelRenewalCommand(p, principalId, caseId, {
        commandId,
        reason: "Cliente pediu",
      })
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
    expect(p.report).not.toHaveBeenCalled();
  });

  it("is not an unknown outcome of a refund: the error goes up", async () => {
    const p = ports();
    await expect(
      refundCommand(p, principalId, caseId, {
        commandId,
        expectedAmount: "24.90",
        reason: "Cliente pediu",
      })
    ).rejects.toBeInstanceOf(ProviderNotConfiguredError);
    expect(p.report).not.toHaveBeenCalled();
  });
});
