import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CustomerAnonymizedError,
  CustomerNotFoundError,
  CustomerVersionConflictError,
  InvalidCustomerDuplicateSearchError,
  InvalidCustomerProfileError,
  normalizeCustomerDuplicateSearch,
  normalizeCustomerProfile,
  transitionCustomerLifecycle,
} from "./customer";

describe("the refusals about a customer", () => {
  it.each([
    [
      "an invalid profile",
      new InvalidCustomerProfileError(),
      "invalid_customer_profile",
      "InvalidCustomerProfileError",
    ],
    [
      "an invalid duplicate search",
      new InvalidCustomerDuplicateSearchError(),
      "invalid_customer_duplicate_search",
      "InvalidCustomerDuplicateSearchError",
    ],
    [
      "a customer that does not exist",
      new CustomerNotFoundError(),
      "customer_not_found",
      "CustomerNotFoundError",
    ],
    [
      "a customer edited by someone else",
      new CustomerVersionConflictError(),
      "customer_version_conflict",
      "CustomerVersionConflictError",
    ],
    [
      "an anonymized customer",
      new CustomerAnonymizedError(),
      "customer_anonymized",
      "CustomerAnonymizedError",
    ],
  ])(
    "carries a stable code, message and name for %s",
    (_what, error, code, name) => {
      expect(error).toBeInstanceOf(Error);
      expect(error.code).toBe(code);
      expect(error.message).toBe(code);
      expect(error.name).toBe(name);
    }
  );

  it("is what the normalizers throw for a profile or a search that cannot be saved", () => {
    expect(() => normalizeCustomerProfile({ name: "Ana" })).toThrow(
      expect.objectContaining({ code: "invalid_customer_profile" })
    );
    expect(() => normalizeCustomerDuplicateSearch({})).toThrow(
      expect.objectContaining({ code: "invalid_customer_duplicate_search" })
    );
  });
});

describe("archiving a customer without saying when", () => {
  const NOW = new Date("2026-12-21T02:30:00.000Z");

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stamps the archive with the current moment", () => {
    const transition = transitionCustomerLifecycle(null, "archive");

    expect(transition.changed).toBe(true);
    expect(transition.lifecycle).toBe("archived");
    expect(transition.archivedAt?.toISOString()).toBe(NOW.toISOString());
  });

  it("keeps the first archive moment when archiving again", () => {
    const first = new Date("2026-10-10T12:00:00.000Z");

    expect(transitionCustomerLifecycle(first, "archive").archivedAt).toBe(
      first
    );
  });
});
