import type { CustomerReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { draftOfCustomer, emptyCustomerDraft } from "./customer-draft";

describe("the values of the customer form draft", () => {
  it("starts every field empty, so a new customer opens a blank form", () => {
    expect(emptyCustomerDraft).toEqual({
      email: "",
      name: "",
      notes: "",
      phone: "",
    });
  });

  it("turns the fields a customer does not have into empty texts, never null", () => {
    const customer = {
      email: null,
      name: "Ana",
      notes: null,
      phone: null,
    } as CustomerReadModel;
    expect(draftOfCustomer(customer)).toEqual({
      email: "",
      name: "Ana",
      notes: "",
      phone: "",
    });
  });

  it("copies the fields a customer has", () => {
    const customer = {
      email: "ana@example.com",
      name: "Ana Lima",
      notes: "VIP",
      phone: "11900000003",
    } as CustomerReadModel;
    expect(draftOfCustomer(customer)).toEqual({
      email: "ana@example.com",
      name: "Ana Lima",
      notes: "VIP",
      phone: "11900000003",
    });
  });
});
