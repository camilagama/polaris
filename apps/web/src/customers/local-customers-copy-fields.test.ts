import type { LocalCustomerReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  findLocalDuplicates,
  listLocalCustomers,
  toCustomerReadModel,
  toLocalCustomerRow,
} from "./local-customers";

const ORG = "org-1";
const AT = "2026-10-14T12:00:00.000Z";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const row = (
  n: number,
  overrides: Partial<LocalCustomerReadModel> = {}
): LocalCustomerReadModel => ({
  archivedAt: null,
  email: null,
  id: uuid(n),
  name: `Cliente ${n}`,
  notes: null,
  phone: null,
  updatedAt: AT,
  version: 1,
  ...overrides,
});

describe("the fields the device copy stands in for", () => {
  it("tells the last change as the creation date, which the device does not keep", () => {
    expect(toCustomerReadModel(row(1), ORG).createdAt).toBe(AT);
  });

  it("keeps the archived state when the server's answer goes back to the device", () => {
    const archived = toCustomerReadModel(
      row(2, { archivedAt: AT, email: "a@b.com" }),
      ORG
    );
    expect(toLocalCustomerRow(archived).archivedAt).toBe(AT);
  });
});

describe("the order of customers with the same name", () => {
  it("lists them by ID, smallest first", () => {
    const rows = [
      row(3, { name: "Ana" }),
      row(1, { name: "Ana" }),
      row(2, { name: "Ana" }),
    ];
    expect(
      listLocalCustomers(rows, ORG, "active").map((customer) => customer.id)
    ).toEqual([uuid(1), uuid(2), uuid(3)]);
  });
});

describe("the possible duplicates of a search with one contact only", () => {
  it("does not match by phone a customer with no phone when only the e-mail was typed", () => {
    const rows = [
      row(1, { email: "ana@b.com" }),
      row(2, { email: "outra@b.com" }),
    ];
    const found = findLocalDuplicates(rows, ORG, { email: "ana@b.com" });
    expect(found.map((match) => [match.customer.id, match.matchedBy])).toEqual([
      [uuid(1), ["email"]],
    ]);
  });
});
