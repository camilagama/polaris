import { approvedRetention } from "@polaris/domain/privacy/retention";
import { describe, expect, it } from "vitest";
import { buildAttention } from "./attention";
import type { OutboxCommand } from "./outbox/command";
import type { OutboxSnapshot } from "./outbox/outbox";

const DAY_MS = 86_400_000;

const command: OutboxCommand = {
  attempts: 1,
  baseVersion: null,
  commandId: "0199c2d0-0000-7000-8000-000000000001",
  createdAt: "2026-10-14T12:30:00.000Z",
  deviceId: "0199c2d0-0000-7000-8000-000000000384",
  lastAttemptAt: "2026-10-14T12:31:00.000Z",
  lease: "lease",
  organizationId: "0199c2d0-0000-7000-8000-000000000385",
  payload: {},
  rejection: { at: "2026-10-14T12:32:00.000Z", code: "command_too_old" },
  seq: 1,
  status: "rejected",
  type: "product.create",
};

const snapshot: OutboxSnapshot = {
  blockedBy: command,
  commands: [command],
  pending: 0,
  rejected: 1,
  sending: 0,
};

describe("command_too_old text", () => {
  it("names the days the server keeps a command result", () => {
    const { items } = buildAttention(snapshot, new Set());

    expect(items).toHaveLength(1);
    expect(items[0]?.detail).toContain(
      `${approvedRetention("sync_commands") / DAY_MS} dias`
    );
  });
});
