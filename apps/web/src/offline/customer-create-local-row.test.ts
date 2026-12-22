import type { LocalCustomerReadModel } from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import {
  createOfflineCustomer,
  restorePendingCustomers,
} from "./customer-create";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import { FakeWriter } from "./test-support";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const customerId = uuid(201);

const input = {
  email: "ana@exemplo.com.br",
  name: "Ana Souza",
  notes: "Prefere entrega pela manhã",
  phone: "11900000001",
};

const expectedRow: LocalCustomerReadModel = {
  archivedAt: null,
  email: "ana@exemplo.com.br",
  id: customerId,
  name: "Ana Souza",
  notes: "Prefere entrega pela manhã",
  phone: "11900000001",
  updatedAt: now.toISOString(),
  version: 1,
};

async function setup(writer = new FakeWriter()) {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["customer:update"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(now.getTime() + 24 * 3_600_000),
      grantId: uuid(900),
      issuedAt: new Date(now.getTime() - 3_600_000),
      organizationId,
      userId,
    }),
    key
  );
  const outbox = new Outbox({
    deviceId,
    now: () => now,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId,
  });
  const create = () =>
    createOfflineCustomer({
      deviceId,
      input,
      lease,
      newCommandId: () => uuid(101),
      newCustomerId: () => customerId,
      now: () => now,
      organizationId,
      outbox,
      writer,
    });
  return { create, outbox, writer };
}

describe("the local row of a customer created offline", () => {
  it("carries every field the person typed, in the returned row and the written one", async () => {
    const { create, writer } = await setup();

    const { customer } = await create();

    expect(customer).toEqual(expectedRow);
    expect(writer.customer(customerId)).toEqual(expectedRow);
  });

  it("is written again, field by field, from the queued command", async () => {
    const { create, outbox, writer } = await setup();
    await create();
    await writer.remove("customers", [customerId]);

    await restorePendingCustomers(outbox, writer);

    expect(writer.customer(customerId)).toEqual(expectedRow);
  });

  it("does not report the customer as created before the local write finishes", async () => {
    const writer = new FakeWriter();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const upsert = writer.upsert.bind(writer);
    let reachedWrite: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      reachedWrite = resolve;
    });
    writer.upsert = async (collection, rows) => {
      reachedWrite();
      await gate;
      await upsert(collection, rows);
    };
    const { create } = await setup(writer);
    let settled = false;

    const pending = create().then((result) => {
      settled = true;
      return result;
    });
    await reached;
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    release();
    await pending;
    expect(writer.customer(customerId)).toEqual(expectedRow);
  });
});
