import { describe, expect, it, vi } from "vitest";
import { createCustomerUpdateHandler } from "./customer-update";

const customerId = "0199c2d0-0000-7000-8000-0000000000c1";
const commandId = "0199c2d0-0000-7000-8000-0000000000a1";
const identity = {
  capability: "sync:push",
  organizationId: "org-1",
  role: "owner",
  userId: "user-1",
};

function handlerAnswering(changed: boolean, version: number) {
  const updateCustomer = vi.fn(() =>
    Promise.resolve({ changed, customer: { id: customerId, version } })
  );
  return {
    handler: createCustomerUpdateHandler({
      updateCustomer: updateCustomer as never,
    }),
    updateCustomer,
  };
}

describe("customer.update handler: version and result", () => {
  it("takes the first edit of a customer (version 1) and keeps its notes", async () => {
    const { handler, updateCustomer } = handlerAnswering(true, 2);
    const payload = handler.parse({
      customerId,
      name: "Ana",
      notes: "Entrega só de manhã",
      phone: "11",
    });
    await handler.execute({} as never, identity, payload, {
      baseVersion: 1,
      commandId,
    });
    expect(updateCustomer).toHaveBeenCalledWith(
      {},
      identity,
      expect.objectContaining({
        expectedVersion: 1,
        notes: "Entrega só de manhã",
      })
    );
  });

  it("answers an edit that changed nothing as unchanged, at the version the server kept", async () => {
    const { handler } = handlerAnswering(false, 3);
    const payload = handler.parse({ customerId, name: "Ana", phone: "11" });
    await expect(
      handler.execute({} as never, identity, payload, {
        baseVersion: 3,
        commandId,
      })
    ).resolves.toEqual({ changed: false, customerId, version: 3 });
  });
});
