import { describe, expect, it } from "vitest";
import { isCustomerPayload } from "./customer-payload";

describe("isCustomerPayload", () => {
  it("aceita um payload com customerId e name em texto", () => {
    expect(
      isCustomerPayload({
        customerId: "c1",
        email: null,
        name: "Ana",
        notes: null,
        phone: null,
      })
    ).toBe(true);
  });

  it("recusa null e texto solto", () => {
    expect(isCustomerPayload(null)).toBe(false);
    expect(isCustomerPayload("texto")).toBe(false);
  });

  it("recusa payload sem customerId", () => {
    expect(isCustomerPayload({ name: "Ana" })).toBe(false);
  });

  it("recusa name que não é texto", () => {
    expect(isCustomerPayload({ customerId: "c1", name: 1 })).toBe(false);
  });
});
