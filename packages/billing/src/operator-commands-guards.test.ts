import { createHash } from "node:crypto";
import type { BillingStore } from "@polaris/db/billing-store";
import { logger } from "@polaris/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelRenewalEventId,
  refundCancelEventId,
  refundCurrentPeriod,
} from "./operator-commands";
import type { BillingProviderPort, RefundOptions } from "./provider-port";

const now = () => new Date("2026-10-14T12:00:00.000Z");
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const request = { organizationId, requestId: "req-guard-1" };
const decision = {
  actor: "admin:principal-1",
  reason: "Cliente pediu por e-mail",
};
const link = {
  provider: "asaas",
  providerRef: "link-ref-0001",
  providerSubscriptionId: "sub_link0001",
};

function fakePort(cancellation: "cancelled" | "nothing_to_cancel") {
  return {
    cancelRenewal: vi.fn(() => Promise.resolve(cancellation)),
    provider: "asaas",
    refundCurrentPeriod: vi.fn(
      async (
        _providerRef: string,
        _now: Date,
        _subscriptionId: string | null,
        _charge: unknown,
        options?: RefundOptions
      ) => {
        await options?.beforeRefund?.({ amount: "24.90" });
        return "refund_requested" as const;
      }
    ),
    refundsEnabled: true,
  } as unknown as BillingProviderPort;
}

function fakeStore(overrides: Record<string, unknown> = {}) {
  const fake = {
    processEvent: vi.fn(() => Promise.resolve({ status: "applied" })),
    readCurrentCharge: vi.fn(() =>
      Promise.resolve({ amount: "24.90", eventId: "charge-event" })
    ),
    readProviderLink: vi.fn(() => Promise.resolve(link)),
    // a record that gives Pro and shows no cancellation
    readRecord: vi.fn(() =>
      Promise.resolve({ cancelAtPeriodEnd: false, state: "active" })
    ),
    recordAmountMismatchIncident: vi.fn(() => Promise.resolve()),
    recordEvent: vi.fn(() => Promise.resolve({ duplicate: false, id: "ev-1" })),
    recordOperatorDecision: vi.fn(() => Promise.resolve()),
    withOrganizationLock: vi.fn(
      (_organizationId: string, operation: () => Promise<unknown>) =>
        operation()
    ),
    ...overrides,
  };
  return { fake, store: fake as unknown as BillingStore };
}

beforeEach(() => {
  vi.spyOn(logger, "info").mockImplementation(() => undefined);
  vi.spyOn(logger, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const operatorAlerts = () =>
  vi
    .mocked(logger.warn)
    .mock.calls.filter(([event]) => event === "billing_operator_command");

describe("the IDs of the cancellation facts", () => {
  it.each([
    ["cancel_renewal", cancelRenewalEventId],
    ["refund_cancel", refundCancelEventId],
  ])(
    "of %s carry the first 32 hex digits of the SHA-256 of the reference",
    async (command, eventIdOf) => {
      // the digest of this reference has bytes below 0x10, which must keep their zero
      const providerRef = "link-ref-0007";
      const hex = createHash("sha256").update(providerRef).digest("hex");

      await expect(eventIdOf("req-42", providerRef)).resolves.toBe(
        `command:${command}:req-42:${hex.slice(0, 32)}`
      );
    }
  );
});

describe("a refund with no operator's decision (the Gate 7 script)", () => {
  it("writes no decision in the ledger and raises no operator's alert", async () => {
    const { fake, store } = fakeStore();

    await expect(
      refundCurrentPeriod(
        { now, portFor: () => fakePort("cancelled"), store },
        request
      )
    ).resolves.toBe("refund_requested");

    expect(fake.recordOperatorDecision).not.toHaveBeenCalled();
    expect(operatorAlerts()).toHaveLength(0);
  });
});

describe("the operator's refund refused before it reaches the provider", () => {
  it("raises no operator's alert when the amount changed", async () => {
    const { store } = fakeStore();

    await expect(
      refundCurrentPeriod(
        { now, portFor: () => fakePort("cancelled"), store },
        { ...request, decision, expectedAmount: "19.90" }
      )
    ).resolves.toBe("amount_changed");

    expect(operatorAlerts()).toHaveLength(0);
  });

  it("opens no incident when the record names no charge event (ADR 0105)", async () => {
    const { fake, store } = fakeStore({
      readCurrentCharge: vi.fn(() =>
        Promise.resolve({ amount: "19.90", eventId: null })
      ),
    });

    await expect(
      refundCurrentPeriod(
        { now, portFor: () => fakePort("cancelled"), store },
        { ...request, decision, expectedAmount: "19.90" }
      )
    ).resolves.toBe("amount_changed");

    expect(fake.recordAmountMismatchIncident).not.toHaveBeenCalled();
  });
});

describe("the cancellation that comes before a refund", () => {
  it("writes no cancellation when the provider had nothing to cancel", async () => {
    const { fake, store } = fakeStore();
    const port = fakePort("nothing_to_cancel");

    await expect(
      refundCurrentPeriod({ now, portFor: () => port, store }, request)
    ).resolves.toBe("refund_requested");

    expect(port.cancelRenewal).toHaveBeenCalledOnce();
    expect(fake.recordEvent).not.toHaveBeenCalled();
  });

  it("logs that the record did not take the cancellation", async () => {
    const { store } = fakeStore({
      processEvent: vi.fn(() => Promise.resolve({ status: "ignored" })),
    });

    await refundCurrentPeriod(
      { now, portFor: () => fakePort("cancelled"), store },
      request
    );

    expect(logger.info).toHaveBeenCalledWith(
      "billing_refund_command",
      expect.objectContaining({ renewal: "cancelled:ignored" })
    );
  });
});
