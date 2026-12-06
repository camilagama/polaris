import { describe, expect, it } from "vitest";
import {
  NO_EXPORT_PERMISSION_TEXT,
  REQUEST_FAILED_TEXT,
  requestRefusal,
} from "./data-export-model";

/**
 * Which refusals of Pedir cópia turn the button off until the list is read again (`repeatsNow`): only the limit of 3
 * a day and the copy already in preparation do; a missing legal acceptance, a missing permission and any other failure
 * do not. The errors are written by hand.
 */
const rpcError = (code: string, status: number, reason?: string) =>
  Object.assign(new Error(code), {
    code,
    data: reason === undefined ? undefined : { reason },
    status,
  });

describe("a request refused for a reason that does not turn the button off", () => {
  it("does not turn the button off when the legal acceptance is missing", () => {
    const refusal = requestRefusal(
      rpcError("FORBIDDEN", 403, "legal_acceptance_required")
    );

    expect(refusal.repeatsNow).toBe(false);
    expect(refusal.text).toContain("Termos de Uso");
  });

  it("does not turn the button off when the person is not the owner", () => {
    expect(
      requestRefusal(rpcError("FORBIDDEN", 403, "capability_denied"))
    ).toEqual({ repeatsNow: false, text: NO_EXPORT_PERMISSION_TEXT });
  });

  it("does not turn the button off after a refusal nobody named", () => {
    expect(
      requestRefusal(rpcError("BAD_REQUEST", 400, "invalid_export_request"))
    ).toEqual({ repeatsNow: false, text: REQUEST_FAILED_TEXT });
  });
});
