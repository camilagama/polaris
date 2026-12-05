import { describe, expect, it } from "vitest";
import {
  InvalidCustomerDuplicateSearchError,
  InvalidCustomerProfileError,
  MAX_CUSTOMER_EMAIL_LENGTH,
  MAX_CUSTOMER_NOTES_LENGTH,
  MAX_CUSTOMER_PHONE_LENGTH,
  normalizeCustomerDuplicateSearch,
  normalizeCustomerProfile,
} from "./customer";

const profile = (fields: { email?: string; notes?: string; phone?: string }) =>
  normalizeCustomerProfile({ name: "Ana", ...fields });

describe("the longest text of a customer", () => {
  it("fixes the limits of the phone, the e-mail and the notes", () => {
    expect([
      MAX_CUSTOMER_PHONE_LENGTH,
      MAX_CUSTOMER_EMAIL_LENGTH,
      MAX_CUSTOMER_NOTES_LENGTH,
    ]).toEqual([40, 254, 2000]);
  });

  it("takes a phone of exactly 40 characters, and refuses one of 41", () => {
    expect(profile({ phone: "1".repeat(40) }).phone).toHaveLength(40);
    expect(() => profile({ phone: "1".repeat(41) })).toThrow(
      InvalidCustomerProfileError
    );
  });

  it("takes an e-mail of exactly 254 characters, and refuses one of 255", () => {
    expect(profile({ email: "e".repeat(254) }).email).toHaveLength(254);
    expect(() => profile({ email: "e".repeat(255) })).toThrow(
      InvalidCustomerProfileError
    );
  });

  it("takes notes of exactly 2000 characters, and refuses 2001", () => {
    const withPhone = { phone: "11999990000" };
    expect(
      profile({ ...withPhone, notes: "n".repeat(2000) }).notes
    ).toHaveLength(2000);
    expect(() => profile({ ...withPhone, notes: "n".repeat(2001) })).toThrow(
      InvalidCustomerProfileError
    );
  });
});

describe("the search for a customer that looks the same", () => {
  it("takes the e-mail alone and the phone alone, and refuses neither", () => {
    expect(normalizeCustomerDuplicateSearch({ email: "a@b.co" })).toEqual({
      email: "a@b.co",
      phone: null,
    });
    expect(normalizeCustomerDuplicateSearch({ phone: "11999990000" })).toEqual({
      email: null,
      phone: "11999990000",
    });
    expect(() => normalizeCustomerDuplicateSearch({})).toThrow(
      InvalidCustomerDuplicateSearchError
    );
  });

  it("takes a phone of 40 and an e-mail of 254 characters, and refuses one more", () => {
    expect(
      normalizeCustomerDuplicateSearch({ phone: "1".repeat(40) }).phone
    ).toHaveLength(40);
    expect(() =>
      normalizeCustomerDuplicateSearch({ phone: "1".repeat(41) })
    ).toThrow(InvalidCustomerDuplicateSearchError);
    expect(
      normalizeCustomerDuplicateSearch({ email: "e".repeat(254) }).email
    ).toHaveLength(254);
    expect(() =>
      normalizeCustomerDuplicateSearch({ email: "e".repeat(255) })
    ).toThrow(InvalidCustomerDuplicateSearchError);
  });
});
