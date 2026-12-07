import { describe, expect, it } from "vitest";
import { filterCustomers, hasCustomerContact } from "./customers-model";

const people = [
  { email: null, name: "Ana", phone: "11999990000" },
  { email: null, name: "Beto", phone: "21988887777" },
];

describe("finding a customer by a phone typed with spaces around it", () => {
  it("drops a typed +55 and the spaces before it, so a partial DDD finds the customer", () => {
    expect(
      filterCustomers(people, "  +55 11").map((person) => person.name)
    ).toEqual(["Ana"]);
    expect(
      filterCustomers(people, "+55 21 ").map((person) => person.name)
    ).toEqual(["Beto"]);
  });
});

describe("a customer with only spaces typed as the e-mail", () => {
  it("has no contact", () => {
    expect(
      hasCustomerContact({ email: "   ", name: "Ana", notes: "", phone: "" })
    ).toBe(false);
  });
});
