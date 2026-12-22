import type { BillingProviderPort } from "@polaris/billing/provider-port";
import type { OwnerCommandRecord } from "@polaris/db/billing-store";
import { logger } from "@polaris/observability/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type OwnerCommandDependencies,
  OwnerCommandRefusal,
  ownerRequestRefund,
} from "./owner-commands";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const HOUR = 3_600_000;
const anchoredAt = new Date("2026-10-12T15:00:00.000Z");

const record: OwnerCommandRecord = {
  accessEndsAt: new Date("2026-11-11T03:00:00.000Z"),
  cancelAtPeriodEnd: true,
  currentChargeAmount: "24.90",
  cycleMonths: 12,
  firstCharge: {
    eventId: "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
    periodEndsAt: new Date("2026-11-11T03:00:00.000Z"),
  },
  firstChargeAmount: "24.90",
  firstChargeAt: new Date("2026-10-10T18:00:00.000Z"),
  firstChargeOn: "2026-10-10",
  link: {
    provider: "asaas",
    providerRef: "link-ref-0001",
    providerSubscriptionId: "sub_link0001",
  },
  pendingCycleMonths: null,
  priceAmount: "29.90",
  provider: "asaas",
  refundRequestedAt: anchoredAt,
  refundRequestId: "11111111-1111-4111-8111-111111111111",
  revoked: { reason: "chargeback" } as OwnerCommandRecord["revoked"],
  state: "active",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the owner's refund asked again after its window is gone for another reason than the 72 hours", () => {
  it("is nothing_to_refund, not refund_window_expired, while the anchor is inside the 72 hours", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const now = new Date(anchoredAt.getTime() + HOUR);
    const port = {
      cancelRenewal: vi.fn(),
      refundCurrentPeriod: vi.fn(),
      refundsEnabled: true,
    };
    const store = {
      anchorRefundRequest: vi.fn(),
      claimProviderCommand: vi.fn(() => Promise.resolve(true)),
      databaseNow: vi.fn(() => Promise.resolve(now)),
      hasLedgerEvent: vi.fn(() => Promise.resolve(false)),
      processEvent: vi.fn(),
      readOwnerCommandRecord: vi.fn(() => Promise.resolve({ ...record })),
      recordCancellationFeedback: vi.fn(),
      recordEvent: vi.fn(),
      withOrganizationLock: vi.fn(
        (_id: string, operation: () => Promise<unknown>) => operation()
      ),
    };
    const dependencies = {
      portFor: () => port as unknown as BillingProviderPort,
      store,
    } as unknown as OwnerCommandDependencies;

    const error = await ownerRequestRefund(dependencies, {
      organizationId,
      requestId: "22222222-2222-4222-8222-222222222222",
    }).then(
      () => null,
      (failure: unknown) => failure
    );

    expect(error).toBeInstanceOf(OwnerCommandRefusal);
    expect(error).toMatchObject({
      audit: "billing.command_refused",
      code: "nothing_to_refund",
    });
    expect(warn).not.toHaveBeenCalledWith(
      "billing_refund_window_expired",
      expect.anything()
    );
    expect(store.anchorRefundRequest).not.toHaveBeenCalled();
    expect(port.refundCurrentPeriod).not.toHaveBeenCalled();
    expect(port.cancelRenewal).not.toHaveBeenCalled();
  });
});
