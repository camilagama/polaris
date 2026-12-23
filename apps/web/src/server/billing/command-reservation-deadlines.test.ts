import { OPERATOR_COMMAND_DEADLINE_MS } from "@polaris/billing/operator-commands";
import { BILLING_RESERVATION_SECONDS } from "@polaris/db/billing-store";
import { describe, expect, it } from "vitest";
import {
  OWNER_COMMAND_BUDGET_MS,
  PROVIDER_CALL_TIMEOUT_MS,
} from "./owner-commands";

/**
 * No call to the provider may still be running when the organization's reservation ends: another command would take
 * it and could ask for a second refund.
 */
describe("the deadlines of a command against the organization's reservation", () => {
  it.each([
    ["the owner's", OWNER_COMMAND_BUDGET_MS],
    ["the operator's", OPERATOR_COMMAND_DEADLINE_MS],
  ])(
    "%s deadline and one more call end before the reservation does",
    (_actor, deadlineMs) => {
      expect(deadlineMs + PROVIDER_CALL_TIMEOUT_MS).toBeLessThan(
        BILLING_RESERVATION_SECONDS * 1000
      );
    }
  );
});
