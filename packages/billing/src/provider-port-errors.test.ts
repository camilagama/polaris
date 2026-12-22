import { describeError } from "@polaris/observability/wide-event";
import { describe, expect, it } from "vitest";
import {
  assertFirstCharge,
  NotFirstChargeError,
  ProviderNotConfiguredError,
  ProviderNotFoundError,
  ProviderRejectedError,
  ProviderResponseMalformedError,
  ProviderUnavailableError,
} from "./provider-port";

describe("what a log keeps of a provider error", () => {
  it.each([
    [
      new NotFirstChargeError(),
      "NotFirstChargeError",
      "refund_not_first_charge",
    ],
    [
      new ProviderUnavailableError(),
      "ProviderUnavailableError",
      "provider_unavailable",
    ],
    [
      new ProviderRejectedError(422),
      "ProviderRejectedError",
      "provider_rejected",
    ],
    [
      new ProviderNotFoundError(),
      "ProviderNotFoundError",
      "provider_not_found",
    ],
    [
      new ProviderResponseMalformedError(),
      "ProviderResponseMalformedError",
      "provider_response_malformed",
    ],
    [
      new ProviderNotConfiguredError(),
      "ProviderNotConfiguredError",
      "billing_provider_not_configured",
    ],
  ])("names %s by its class and code", (error, errorClass, errorCode) => {
    expect(describeError(error)).toEqual({ errorClass, errorCode });
  });
});

describe("assertFirstCharge with half of the first charge recorded", () => {
  const periodEndsAt = new Date("2026-11-14T03:00:00.000Z");

  it.each([
    ["no event ID", { eventId: null, periodEndsAt }],
    ["no period", { eventId: "first-charge", periodEndsAt: null }],
  ])("refuses the refund with %s", (_name, recorded) => {
    expect(() => assertFirstCharge(recorded, periodEndsAt)).toThrow(
      NotFirstChargeError
    );
  });
});
