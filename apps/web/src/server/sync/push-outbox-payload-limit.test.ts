import type { PushCommandReadModel } from "@polaris/contracts";
import type {
  runSyncCommand,
  SyncCommandOutcome,
} from "@polaris/db/sync-command-repository";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it, vi } from "vitest";
import { canonicalJson } from "../../lib/canonical-json";
import { signOfflineLease } from "../../lib/offline-lease-token";
import {
  assertOutboxCommandInput,
  OUTBOX_MAX_PAYLOAD_BYTES,
  type OutboxCommandInput,
} from "../../offline/outbox/command";
import {
  InvalidSyncPayloadError,
  PUSH_REJECTION,
  pushCommands,
  type SyncCommandHandler,
} from "./push";

const key = { id: "k1", secret: "s".repeat(40) };
const keys = { signing: key, verification: [key] };
const hashKeys = { current: "h".repeat(32), previous: [] };
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const commandId = "0199c2d0-0000-7000-8000-000000000001";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const expiresAt = new Date(issuedAt.getTime() + 72 * 3_600_000);
const afterExpiry = new Date(expiresAt.getTime() + 3_600_000);

async function lease() {
  return await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["customer:update"],
      deviceId,
      epoch: 0,
      expiresAt,
      grantId: "0199c2d0-0000-7000-8000-000000000900",
      issuedAt,
      organizationId: "org-1",
      userId: "user-1",
    }),
    key
  );
}

function byteSize(payload: { name: string }): number {
  return new TextEncoder().encode(canonicalJson(payload)).length;
}

function payloadOfDeviceLimit(filler: string): { name: string } {
  const overhead = byteSize({ name: "" });
  const fillerBytes = new TextEncoder().encode(filler).length;
  const room = OUTBOX_MAX_PAYLOAD_BYTES - overhead;
  const repeated = Math.floor(room / fillerBytes);
  const rest = room - repeated * fillerBytes;
  return { name: filler.repeat(repeated) + "x".repeat(rest) };
}

async function sendThroughPush(payload: { name: string }) {
  const execute = vi.fn(() => Promise.resolve({ ok: true }));
  const handler: SyncCommandHandler = {
    capability: "customer:update",
    classify: () => null,
    execute,
    parse: (value) => {
      if (
        typeof value !== "object" ||
        value === null ||
        typeof (value as { name?: unknown }).name !== "string"
      ) {
        throw new InvalidSyncPayloadError();
      }
      return value;
    },
    type: "customer.create",
  };
  const precheckFailures: (string | null)[] = [];
  const run: typeof runSyncCommand = async (
    _transaction,
    _identity,
    input,
    executeCommand
  ) => {
    precheckFailures.push(input.precheckFailure ?? null);
    const outcome: SyncCommandOutcome = input.precheckFailure
      ? {
          code: input.precheckFailure,
          replayed: false,
          result: null,
          status: "rejected",
        }
      : {
          code: null,
          replayed: false,
          result: { ok: true },
          status: "accepted",
        };
    if (outcome.status === "accepted") {
      await executeCommand({} as never);
    }
    return outcome;
  };
  const envelope: PushCommandReadModel = {
    baseVersion: null,
    commandId,
    createdAt: new Date(issuedAt.getTime() + 60_000).toISOString(),
    deviceId,
    lease: await lease(),
    payload,
    type: "customer.create",
  };
  const results = await pushCommands([envelope], {
    handlers: [handler],
    hashKeys,
    keys,
    now: () => afterExpiry,
    runSyncCommand: run,
    withTenant: <T>(
      operation: (transaction: never, identity: never) => Promise<T>
    ) => operation({} as never, {} as never),
  });
  return { envelope, execute, precheckFailures, results };
}

function asOutboxInput(envelope: PushCommandReadModel): OutboxCommandInput {
  return {
    baseVersion: envelope.baseVersion,
    commandId: envelope.commandId,
    deviceId: envelope.deviceId,
    lease: envelope.lease,
    organizationId: "org-1",
    payload: envelope.payload as OutboxCommandInput["payload"],
    type: envelope.type,
  };
}

describe("the size the device may store is the size the server takes", () => {
  it("takes a command of exactly OUTBOX_MAX_PAYLOAD_BYTES of ASCII", async () => {
    const payload = payloadOfDeviceLimit("x");
    expect(byteSize(payload)).toBe(OUTBOX_MAX_PAYLOAD_BYTES);

    const { envelope, execute, precheckFailures, results } =
      await sendThroughPush(payload);

    expect(() =>
      assertOutboxCommandInput(asOutboxInput(envelope))
    ).not.toThrow();
    expect(precheckFailures).toEqual([null]);
    expect(results[0]?.code).not.toBe(PUSH_REJECTION.invalidPayload);
    expect(results[0]?.status).toBe("accepted");
    expect(execute).toHaveBeenCalledOnce();
  });

  it("takes a command of exactly OUTBOX_MAX_PAYLOAD_BYTES made of accented text", async () => {
    const payload = payloadOfDeviceLimit("é");
    expect(byteSize(payload)).toBe(OUTBOX_MAX_PAYLOAD_BYTES);
    expect(payload.name.length).toBeLessThan(OUTBOX_MAX_PAYLOAD_BYTES);

    const { envelope, execute, precheckFailures, results } =
      await sendThroughPush(payload);

    expect(() =>
      assertOutboxCommandInput(asOutboxInput(envelope))
    ).not.toThrow();
    expect(precheckFailures).toEqual([null]);
    expect(results[0]?.code).not.toBe(PUSH_REJECTION.invalidPayload);
    expect(results[0]?.status).toBe("accepted");
    expect(execute).toHaveBeenCalledOnce();
  });
});
