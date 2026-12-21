import { describe, expect, it } from "vitest";
import { filterCustomers } from "./customers-model";

const customer = (name: string, phone: string | null) => ({
  email: null,
  name,
  phone,
});

describe("the search of customers by a phone typed with a country code", () => {
  const ana = customer("Ana", "11900000003");
  const bia = customer("Bia", "11900000004");
  const rita = customer("Rita", "5199000000");

  it("takes the 55 off a pasted 13-digit phone with no plus", () => {
    expect(filterCustomers([ana, bia, rita], "5511900000003")).toEqual([ana]);
  });

  it("takes the 55 off a pasted 12-digit phone with no plus", () => {
    const landline = customer("Lia", "1130000003");
    expect(filterCustomers([ana, landline], "551130000003")).toEqual([
      landline,
    ]);
  });

  it("reads 55 as a country code only when the typed text opens with the plus", () => {
    const first = customer("Cida", "11550000000");
    const other = customer("Davi", "99550000000");
    expect(filterCustomers([first, other], "11+55")).toEqual([first]);
  });
});
