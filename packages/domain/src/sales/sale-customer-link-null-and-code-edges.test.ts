import { describe, expect, it } from "vitest";
import {
  InvalidSaleCustomerLinkError,
  normalizeSaleCustomerLinkCommand,
  SaleCustomerLinkStateError,
} from "./sale-customer-link";

describe("the sale customer link command, at the edges", () => {
  it("refuses a null command as an invalid one", () => {
    expect(() => normalizeSaleCustomerLinkCommand(null as never)).toThrow(
      InvalidSaleCustomerLinkError
    );
  });
});

describe("the refusal of an action that does not fit the attribution", () => {
  it("carries the reason code the screens recognize", () => {
    expect(new SaleCustomerLinkStateError().code).toBe(
      "sale_customer_link_state_conflict"
    );
  });
});
