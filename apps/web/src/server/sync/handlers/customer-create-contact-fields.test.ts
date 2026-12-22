import { describe, expect, it, vi } from "vitest";
import { createCustomerCreateHandler } from "./customer-create";

const customerId = "0199c2d0-0000-7000-8000-0000000000c1";
const commandId = "0199c2d0-0000-7000-8000-0000000000a1";
const identity = {
  capability: "sync:push",
  organizationId: "org-1",
  role: "owner",
  userId: "user-1",
};

describe("customer.create handler: contact fields", () => {
  it("keeps the e-mail the device sent, from the payload to the call that creates the customer", async () => {
    const createCustomer = vi.fn(() =>
      Promise.resolve({ id: customerId, version: 1 })
    );
    const handler = createCustomerCreateHandler({
      createCustomer: createCustomer as never,
    });
    const payload = handler.parse({
      customerId,
      email: "ana@example.com",
      name: "Ana",
    });
    await handler.execute({} as never, identity, payload, {
      baseVersion: null,
      commandId,
    });
    expect(createCustomer).toHaveBeenCalledWith(
      {},
      identity,
      expect.objectContaining({ email: "ana@example.com" })
    );
  });
});
