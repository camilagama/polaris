import { describe, expect, it } from "vitest";
import type { BillingFacts } from "./entitlements";
import {
  applyBillingEvent,
  RejectedBillingEventError,
} from "./subscription-state";

const now = new Date("2026-10-14T12:00:00.000Z");
const DAY = 86_400_000;
const LONGEST_PAID_PERIOD_DAYS = 400;
const context = { now, overFreeLimits: false };

const subscribe = (periodEndsAt: Date) =>
  applyBillingEvent(
    { accessEndsAt: null, state: "free" },
    { periodEndsAt, type: "subscribe" },
    context
  );

const renew = (periodEndsAt: Date) => {
  const trial: BillingFacts = {
    accessEndsAt: new Date(now.getTime() + 3 * DAY),
    state: "trialing",
  };
  return applyBillingEvent(
    trial,
    { periodEndsAt, type: "payment_succeeded" },
    context
  );
};

describe("the longest paid period a provider can confirm", () => {
  const limit = new Date(now.getTime() + LONGEST_PAID_PERIOD_DAYS * DAY);
  const pastLimit = new Date(limit.getTime() + 1);

  it.each([
    ["subscribe", subscribe],
    ["payment_succeeded", renew],
  ])("%s accepts a period that ends exactly 400 days ahead", (_name, run) => {
    expect(run(limit)).toEqual({ accessEndsAt: limit, state: "active" });
  });

  it.each([
    ["subscribe", subscribe],
    ["payment_succeeded", renew],
  ])(
    "%s refuses a period that ends a millisecond past 400 days",
    (_name, run) => {
      let thrown: unknown;
      try {
        run(pastLimit);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(RejectedBillingEventError);
      expect((thrown as RejectedBillingEventError).code).toBe(
        "invalid_period_end"
      );
    }
  );
});
