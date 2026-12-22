import type { LocalCustomerReadModel } from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import {
  overlayPendingCustomerEdits,
  updateOfflineCustomer,
} from "./customer-update";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const customerId = uuid(201);

const serverRow: LocalCustomerReadModel = {
  archivedAt: null,
  email: null,
  id: customerId,
  name: "Ana Souza",
  notes: "Cliente antiga",
  phone: "11900000001",
  updatedAt: "2026-10-14T10:00:00.000Z",
  version: 4,
};

async function queueEdit(notes: string | null) {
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
  const command = await updateOfflineCustomer({
    current: serverRow,
    deviceId,
    input: { name: "Ana Souza", notes, phone: "11900000001" },
    lease,
    newCommandId: () => uuid(301),
    organizationId,
    outbox,
  });
  return { command, outbox };
}

describe("the notes of an offline customer edit", () => {
  it("travel in the queued command", async () => {
    const { command } = await queueEdit("Prefere entrega pela manhã");

    expect(command.payload).toMatchObject({
      notes: "Prefere entrega pela manhã",
    });
  });

  it("show over the server row while the edit waits", async () => {
    const { outbox } = await queueEdit("Prefere entrega pela manhã");
    const { commands } = await outbox.snapshot();

    const [row] = overlayPendingCustomerEdits([serverRow], commands);

    expect(row?.notes).toBe("Prefere entrega pela manhã");
  });

  it("clear the server notes when the edit empties them", async () => {
    const { outbox } = await queueEdit(null);
    const { commands } = await outbox.snapshot();

    const [row] = overlayPendingCustomerEdits([serverRow], commands);

    expect(row?.notes).toBeNull();
  });
});
