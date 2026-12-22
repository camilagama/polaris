import { describe, expect, it } from "vitest";
import {
  ClosureNotRecoverableError,
  closureConfirmationMatches,
  OrganizationNotActiveError,
} from "./closure";

describe("the refusals the screen tells apart", () => {
  // the RPC sends `code` as the reason, and the screens pick their text by it
  it("names a store that is not active", () => {
    expect(new OrganizationNotActiveError().code).toBe(
      "organization_not_active"
    );
  });

  it("names a closure that can no longer be undone", () => {
    expect(new ClosureNotRecoverableError().code).toBe(
      "closure_not_recoverable"
    );
  });
});

describe("the typed confirmation", () => {
  it("reads a non-breaking space or a tab as a space", () => {
    expect(
      closureConfirmationMatches("Loja da Ana", "Loja\u00a0da\u00a0Ana")
    ).toBe(true);
    expect(closureConfirmationMatches("Loja\tda Ana", "Loja da Ana")).toBe(
      true
    );
  });
});
