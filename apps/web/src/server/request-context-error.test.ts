import { describe, expect, it } from "vitest";
import { TenantRequestContextError } from "./request-context-error";

describe("TenantRequestContextError", () => {
  it("carries its code as the message, so a log line that shows the message names the refusal", () => {
    const error = new TenantRequestContextError("organization_id_required");

    expect(error.message).toBe("organization_id_required");
    expect(error.code).toBe("organization_id_required");
  });

  it("has nothing pending unless the refusal names a document", () => {
    expect(new TenantRequestContextError("session_required").pending).toEqual(
      []
    );
  });

  it("keeps the documents it was given as pending", () => {
    const pending = [{ document: "terms" as const, version: 3 }];

    expect(
      new TenantRequestContextError("legal_acceptance_required", pending)
        .pending
    ).toEqual(pending);
  });
});
