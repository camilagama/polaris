import { describe, expect, it, vi } from "vitest";
import type { WorkerBindings } from "../environment";
import { createRenewalStatusReader } from "./renewal-status";

const bindings = {
  BILLING_HYPERDRIVE: { connectionString: "postgresql://billing.invalid/db" },
} as unknown as WorkerBindings;

const checkout = {
  provider: "asaas",
  providerRef: "pol_checkout",
  providerSubscriptionId: null,
};

describe("the renewal status of a closed organization with a checkout still open", () => {
  it("asks the ledger about that organization's own checkout, and a given-up one is cancelled", async () => {
    const asked: [string, unknown][] = [];
    const store = {
      checkoutDiscarded: vi.fn((id: string, link: unknown) => {
        asked.push([id, link]);
        return Promise.resolve(id === "org-b");
      }),
      close: vi.fn(() => Promise.resolve()),
      readProviderLink: vi.fn(() => Promise.resolve(checkout)),
      readRecord: vi.fn(() =>
        Promise.resolve({ cancelAtPeriodEnd: false, state: "free" })
      ),
    };
    const read = createRenewalStatusReader((() => store) as never);

    const statuses = await read(bindings, ["org-a", "org-b"]);

    expect(asked).toEqual([
      ["org-a", checkout],
      ["org-b", checkout],
    ]);
    expect(Object.fromEntries(statuses)).toEqual({
      "org-a": "pending",
      "org-b": "cancelled",
    });
  });
});
