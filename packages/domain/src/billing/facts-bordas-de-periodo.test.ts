import { describe, expect, it } from "vitest";
import {
  type BillingFact,
  type BillingRecord,
  type ReconcileContext,
  type RevokedPayment,
  reconcileFact,
} from "./facts";
import { MAX_PERIOD_DAYS } from "./subscription-state";

const DAY = 86_400_000;
const base = new Date("2026-10-14T12:00:00.000Z");
const at = (days: number) => new Date(base.getTime() + days * DAY);
const context: ReconcileContext = { now: base, overFreeLimits: false };

const freeWith = (revoked: RevokedPayment | null): BillingRecord => ({
  accessEndsAt: null,
  cancelAtPeriodEnd: false,
  cycleMonths: null,
  lastFactAt: null,
  pendingCycleMonths: null,
  revoked,
  state: "free",
  trialConsumed: true,
});

const taken = (
  reason: RevokedPayment["reason"],
  periodEndsAt: Date
): RevokedPayment => ({
  cancelAtPeriodEnd: false,
  cycleMonths: reason === "won" ? null : 1,
  periodEndsAt,
  reason,
});

const refunded = (periodEndsAt: Date): BillingFact => ({
  occurredAt: base,
  periodEndsAt,
  type: "charge_refunded",
});

const reversed = (periodEndsAt: Date): BillingFact => ({
  occurredAt: base,
  periodEndsAt,
  type: "dispute_reversed",
});

describe("two period ends a day apart are the same period, no more", () => {
  it("a second refund exactly a day after the first is the same payment", () => {
    const record = freeWith(taken("refund", at(30)));

    expect(reconcileFact(record, refunded(at(31)), context)).toEqual({
      outcome: "ignored",
      reason: "not_applicable",
    });
    const later = reconcileFact(
      record,
      refunded(new Date(at(31).getTime() + 1)),
      context
    );
    expect(later.outcome).toBe("applied");
  });

  it("the confirmation of a refunded charge, a day after the refunded period, revives nothing", () => {
    const record = freeWith(taken("refund", at(30)));
    const confirmation = (periodEndsAt: Date): BillingFact => ({
      cycleMonths: 1,
      occurredAt: base,
      periodEndsAt,
      type: "charge_succeeded",
    });

    expect(reconcileFact(record, confirmation(at(31)), context)).toEqual({
      outcome: "ignored",
      reason: "not_applicable",
    });
    const next = reconcileFact(
      record,
      confirmation(new Date(at(31).getTime() + 1)),
      context
    );
    expect(next).toMatchObject({
      outcome: "applied",
      record: { state: "active" },
    });
  });
});

describe("a payment taken back that is not on the record yet", () => {
  it("is remembered up to the longest paid period and not a millisecond beyond", () => {
    const record = freeWith(null);
    const longest = at(MAX_PERIOD_DAYS);

    expect(reconcileFact(record, refunded(longest), context)).toMatchObject({
      outcome: "applied",
      record: { revoked: { periodEndsAt: longest, reason: "refund" } },
    });
    expect(
      reconcileFact(record, refunded(new Date(longest.getTime() + 1)), context)
    ).toEqual({ outcome: "ignored", reason: "not_applicable" });
  });

  it("the refund of a payment already refunded adds nothing, and a refund still overrides a chargeback", () => {
    expect(
      reconcileFact(
        freeWith(taken("refund", at(30))),
        refunded(at(30)),
        context
      )
    ).toEqual({ outcome: "ignored", reason: "not_applicable" });
    expect(
      reconcileFact(
        freeWith(taken("chargeback", at(30))),
        refunded(at(30)),
        context
      )
    ).toMatchObject({
      outcome: "applied",
      record: { revoked: { reason: "refund" } },
    });
  });
});

describe("a chargeback won before it was applied", () => {
  it("is not pushed out by a win of the same period a few hours later, but is by a later period", () => {
    const record = freeWith(taken("won", at(30)));

    expect(
      reconcileFact(
        record,
        reversed(new Date(at(30).getTime() + 3_600_000)),
        context
      )
    ).toEqual({ outcome: "ignored", reason: "not_applicable" });
    expect(reconcileFact(record, reversed(at(32)), context)).toMatchObject({
      outcome: "applied",
      record: { revoked: { periodEndsAt: at(32), reason: "won" } },
    });
  });
});
