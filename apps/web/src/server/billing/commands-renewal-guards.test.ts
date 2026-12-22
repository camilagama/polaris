import type {
  BillingProviderPort,
  PreparedSubscription,
} from "@polaris/billing/provider-port";
import type { BillingStore } from "@polaris/db/billing-store";
import { logger, opaqueId } from "@polaris/observability/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startCardCheckout } from "./commands";

const now = new Date("2026-10-14T12:00:00.000Z");
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const link = {
  provider: "asaas",
  providerRef: "link-ref-0001",
  providerSubscriptionId: "sub_link0001",
};
const prepared: PreparedSubscription = {
  checkoutId: "c6d42a6f-0000-4000-8000-000000000001",
  handoff: { kind: "redirect", url: "https://sandbox.asaas.com/checkout" },
  providerRef: "c6d42a6f-0000-4000-8000-000000000001",
};
const input = {
  amount: "249.00",
  cycleMonths: 12 as const,
  organizationId,
  priceId: "pro-12",
  trial: false,
  userId: "verified-session-user",
};

afterEach(() => {
  vi.restoreAllMocks();
});

function fakePort(
  cancelled: "cancelled" | "nothing_to_cancel",
  provider: "asaas" | "woovi" = "asaas"
) {
  return {
    cancelRenewal: vi.fn(() => Promise.resolve(cancelled)),
    discardCheckout: vi.fn(() => Promise.resolve("discarded" as const)),
    hasSubscription: vi.fn(() => Promise.resolve(false)),
    prepareSubscription: vi.fn(() => Promise.resolve(prepared)),
    provider,
  } as unknown as BillingProviderPort;
}

function fakeStore(record: unknown, oldLink: typeof link = link) {
  return {
    attachProvider: vi.fn(() => Promise.resolve(null)),
    readProviderLink: vi.fn(() => Promise.resolve(oldLink)),
    readRecord: vi.fn(() => Promise.resolve(record)),
    startTrial: vi.fn(() => Promise.resolve({})),
  } as unknown as BillingStore;
}

describe("the refusal of a checkout for a store that already has Pro", () => {
  it.each([
    [
      "a renewal cancelled without a known end of the access",
      { accessEndsAt: null, cancelAtPeriodEnd: true, state: "active" },
    ],
    [
      "a paid period whose renewal was not cancelled",
      {
        accessEndsAt: new Date("2026-11-14T12:00:00.000Z"),
        cancelAtPeriodEnd: false,
        state: "active",
      },
    ],
  ])(
    "is already_subscribed, not renewal_cancelled_until, for %s",
    async (_name, record) => {
      const port = fakePort("cancelled");

      const refusal = await startCardCheckout(
        { now: () => now, port, store: fakeStore(record) },
        input
      ).catch((error: unknown) => error);

      expect(refusal).toMatchObject({
        code: "already_subscribed",
        until: null,
      });
      expect(port.prepareSubscription).not.toHaveBeenCalled();
    }
  );
});

describe("the operator's log of the old renewal that was still alive", () => {
  it("is written when the provider cancelled it just now, naming the old link's provider apart from the checkout's", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const oldPort = fakePort("cancelled", "woovi");

    await startCardCheckout(
      {
        now: () => now,
        port: fakePort("nothing_to_cancel"),
        portFor: () => oldPort,
        store: fakeStore({ state: "free" }, { ...link, provider: "woovi" }),
      },
      input
    );

    expect(oldPort.cancelRenewal).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "billing_checkout_old_renewal_cancelled",
      {
        oldProvider: "woovi",
        organizationId: opaqueId(organizationId),
        provider: "asaas",
      }
    );
  });

  it("is not written when the provider had nothing left to cancel", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    vi.spyOn(logger, "info").mockImplementation(() => undefined);

    await startCardCheckout(
      {
        now: () => now,
        port: fakePort("nothing_to_cancel"),
        store: fakeStore({ state: "free" }),
      },
      input
    );

    expect(warn).not.toHaveBeenCalled();
  });
});
