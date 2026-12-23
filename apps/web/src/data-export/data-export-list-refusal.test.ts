import { describe, expect, it } from "vitest";
import { legalAcceptanceMessage } from "../lib/rpc-error";
import { listRefusal, NO_EXPORT_PERMISSION_TEXT } from "./data-export-model";

describe("the failed read of the list of copies", () => {
  it("asks for the missing legal acceptance, and does not say only the owner may", () => {
    const error = Object.assign(new Error("legal"), {
      code: "FORBIDDEN",
      data: { reason: "legal_acceptance_required" },
      status: 403,
    });
    expect(listRefusal(error)).toBe(
      legalAcceptanceMessage(error, "suas cópias")
    );
    expect(listRefusal(error)).not.toBe(NO_EXPORT_PERMISSION_TEXT);
  });
});
