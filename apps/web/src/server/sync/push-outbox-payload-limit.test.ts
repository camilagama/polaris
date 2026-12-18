import type { PushCommandReadModel } from "@polaris/contracts";
import type {
  runSyncCommand,
  SyncCommandOutcome,
} from "@polaris/db/sync-command-repository";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "../../lib/canonical-json";
import {
  assertOutboxCommandInput,
  OUTBOX_MAX_PAYLOAD_BYTES,
  type OutboxCommandInput,
} from "../../offline/outbox/command";
import { PUSH_REJECTION, pushCommands } from "./push";
import {
  afterExpiry,
  command,
  handler as handlerDouble,
  hashKeys,
  keys,
  withTenant,
} from "./push-test-doubles";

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
  const { execute, value: handler } = handlerDouble();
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
  const envelope = await command(1, { payload });
  const results = await pushCommands([envelope], {
    handlers: [handler],
    hashKeys,
    keys,
    now: () => afterExpiry,
    runSyncCommand: run,
    withTenant,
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
