import { describe, expect, it } from "vitest";
import type { LocalWriter } from "./bootstrap";
import { pendingCustomers, restorePendingCustomers } from "./customer-create";
import type { OutboxCommand } from "./outbox/command";
import type { Outbox } from "./outbox/outbox";

const queued = (
  seq: number,
  type: string,
  payload: unknown,
  rejectionCode?: string
): OutboxCommand =>
  ({
    attempts: 0,
    baseVersion: null,
    commandId: `cmd-${seq}`,
    createdAt: "2026-11-02T10:00:00.000Z",
    deviceId: "device-1",
    lastAttemptAt: null,
    lease: "lease",
    organizationId: "org-1",
    payload,
    rejection: rejectionCode
      ? { at: "2026-11-02T11:00:00.000Z", code: rejectionCode }
      : null,
    seq,
    status: rejectionCode ? "rejected" : "pending",
    type,
  }) as unknown as OutboxCommand;

const outboxOf = (commands: OutboxCommand[]) =>
  ({ snapshot: () => Promise.resolve({ commands }) }) as unknown as Outbox;

function spyWriter() {
  const upserts: { collection: string; rows: unknown[] }[] = [];
  const writer = {
    upsert: (collection: string, rows: unknown[]) => {
      upserts.push({ collection, rows });
      return Promise.resolve();
    },
  } as unknown as LocalWriter;
  return { upserts, writer };
}

const good = queued(1, "customer.create", {
  customerId: "customer-1",
  email: null,
  name: "Ana",
  notes: null,
  phone: null,
});

describe("the queued customers read back from the outbox", () => {
  it("lists only commands whose payload names both the customer and the person, with the refusal code of a rejected one", async () => {
    const outbox = outboxOf([
      queued(2, "customer.create", null),
      queued(3, "customer.create", "texto"),
      queued(4, "customer.create", { customerId: "customer-4" }),
      queued(5, "customer.create", { name: "Sem id" }),
      queued(6, "customer.create", { customerId: 6, name: "Id numérico" }),
      good,
      queued(7, "customer.update", { customerId: "customer-7", name: "Outro" }),
      queued(
        8,
        "customer.create",
        { customerId: "customer-8", name: "Bia" },
        "validation_failed"
      ),
    ]);
    expect(await pendingCustomers(outbox)).toEqual([
      {
        code: null,
        commandId: "cmd-1",
        customerId: "customer-1",
        state: "pending",
      },
      {
        code: "validation_failed",
        commandId: "cmd-8",
        customerId: "customer-8",
        state: "rejected",
      },
    ]);
  });
});

describe("restoring the local rows of queued customers", () => {
  it("writes nothing, not even an empty batch, when no customer is queued", async () => {
    const { upserts, writer } = spyWriter();
    expect(
      await restorePendingCustomers(
        outboxOf([
          queued(2, "customer.update", { customerId: "c", name: "x" }),
        ]),
        writer
      )
    ).toBe(0);
    expect(upserts).toEqual([]);
  });

  it("restores only the customers whose payload is readable", async () => {
    const { upserts, writer } = spyWriter();
    const count = await restorePendingCustomers(
      outboxOf([
        queued(2, "customer.create", null),
        queued(4, "customer.create", { customerId: "customer-4" }),
        queued(5, "customer.create", { name: "Sem id" }),
        good,
      ]),
      writer
    );
    expect(count).toBe(1);
    expect(upserts).toHaveLength(1);
    expect(upserts[0]?.collection).toBe("customers");
    expect(upserts[0]?.rows).toEqual([
      {
        archivedAt: null,
        email: null,
        id: "customer-1",
        name: "Ana",
        notes: null,
        phone: null,
        updatedAt: "2026-11-02T10:00:00.000Z",
        version: 1,
      },
    ]);
  });
});
