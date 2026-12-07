import type { LocalCustomerReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  overlayPendingCustomerEdits,
  pendingCustomerUpdates,
} from "./customer-update";
import type { OutboxCommand } from "./outbox/command";
import type { Outbox } from "./outbox/outbox";

const queued = (
  seq: number,
  type: string,
  payload: unknown,
  status = "pending"
): OutboxCommand =>
  ({
    attempts: 0,
    baseVersion: 1,
    commandId: `cmd-${seq}`,
    createdAt: "2026-11-02T10:00:00.000Z",
    deviceId: "device-1",
    lastAttemptAt: null,
    lease: "lease",
    organizationId: "org-1",
    payload,
    rejection: null,
    seq,
    status,
    type,
  }) as unknown as OutboxCommand;

const outboxOf = (commands: OutboxCommand[]) =>
  ({ snapshot: () => Promise.resolve({ commands }) }) as unknown as Outbox;

const row: LocalCustomerReadModel = {
  archivedAt: null,
  email: "ana@example.com",
  id: "customer-1",
  name: "Ana",
  notes: null,
  phone: null,
  updatedAt: "2026-11-01T10:00:00.000Z",
  version: 1,
};

const edit = (name: string) => ({
  customerId: "customer-1",
  email: null,
  name,
  notes: null,
  phone: null,
});

describe("the queued customer edits read back from the outbox", () => {
  it("lists only customer.update commands whose payload names both the customer and the person", async () => {
    const outbox = outboxOf([
      queued(1, "customer.update", null),
      queued(2, "customer.update", "texto"),
      queued(3, "customer.update", { customerId: "customer-3" }),
      queued(4, "customer.update", { name: "Sem id" }),
      queued(5, "customer.update", { customerId: 5, name: "Id numérico" }),
      queued(6, "customer.create", edit("Criação")),
      queued(7, "customer.update", edit("Ana Maria")),
    ]);
    expect(await pendingCustomerUpdates(outbox)).toEqual([
      {
        code: null,
        commandId: "cmd-7",
        customerId: "customer-1",
        state: "pending",
      },
    ]);
  });
});

describe("the customer rows with the waiting edits laid over them", () => {
  it("shows the values of the waiting edit it can read and passes over the commands it cannot", () => {
    expect(
      overlayPendingCustomerEdits(
        [row],
        [
          queued(1, "customer.update", null),
          queued(2, "customer.update", { customerId: "customer-1" }),
          queued(3, "customer.update", { name: "Sem id" }),
          queued(4, "customer.update", edit("Ana Maria")),
        ]
      )
    ).toEqual([{ ...row, email: null, name: "Ana Maria" }]);
  });

  it("does not lay a queued creation over the row of the same customer", () => {
    const rows = [row];
    expect(
      overlayPendingCustomerEdits(rows, [
        queued(1, "customer.create", edit("Criação")),
      ])
    ).toBe(rows);
  });
});
