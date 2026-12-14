import { describe, expect, it } from "vitest";
import { formatCustomerPhone } from "./customers-model";

describe("the phone of a customer as the list shows it, one digit either side of 10 and 11", () => {
  // Only 10 and 11 digits are grouped, so a typo with one digit too many or too few must not come back looking like a
  // well-formed number.
  it.each([
    "900000003", // 9 digits
    "119000000031", // 12 digits: a mobile with one digit too many
    "113000000031", // 12 digits: a landline with two digits too many
    "55119000000031", // 14 digits
  ])("leaves %s as it was typed", (digits) => {
    expect(formatCustomerPhone(digits)).toBe(digits);
  });

  it("still groups exactly 10 and 11 digits", () => {
    expect(formatCustomerPhone("1130000003")).toBe("(11) 3000-0003");
    expect(formatCustomerPhone("11900000003")).toBe("(11) 90000-0003");
  });
});
