import type { PushCommandReadModel } from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import {
  PUSH_BATCH_TARGET_BYTES,
  type PushFunction,
  syncOutbox,
} from "./sync-runner";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const now = new Date(issuedAt.getTime() + 3_600_000);
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup() {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(issuedAt.getTime() + 72 * 3_600_000),
      grantId: uuid(900),
      issuedAt,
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
  /** Queues `count` commands whose payload is `bytes` long (`{"note":"..."}` takes 11 bytes besides the text). */
  const queue = async (count: number, bytes: number) => {
    for (let n = 1; n <= count; n += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: queued in order
      await outbox.enqueue({
        baseVersion: null,
        commandId: uuid(n),
        deviceId,
        lease,
        organizationId,
        payload: { note: "x".repeat(bytes - 11) },
        type: "sale.confirm",
      });
    }
  };
  return { outbox, queue };
}

const wireBytes = (command: PushCommandReadModel) =>
  new TextEncoder().encode(JSON.stringify(command)).length;

function answerAll(
  commands: PushCommandReadModel[],
  status: "accepted" | "not_processed"
): Awaited<ReturnType<PushFunction>> {
  return {
    results: commands.map((command) => ({
      code: null,
      commandId: command.commandId,
      replayed: false,
      result: null,
      status,
    })),
  };
}

/** How many bytes a command takes on the wire besides its payload, measured on one that is sent. */
async function overheadOfACommand() {
  const { outbox, queue } = await setup();
  await queue(1, 1024);
  let measured = 0;
  await syncOutbox({
    outbox,
    push: (input) => {
      measured = wireBytes(input.commands[0] as PushCommandReadModel);
      return Promise.resolve(answerAll(input.commands, "accepted"));
    },
  });
  return measured - 1024;
}

describe("the batch that closes at the target size", () => {
  it("holds two commands that add up to exactly the target", async () => {
    const overhead = await overheadOfACommand();
    const { outbox, queue } = await setup();
    await queue(2, PUSH_BATCH_TARGET_BYTES / 2 - overhead);
    const sent: PushCommandReadModel[][] = [];

    await syncOutbox({
      outbox,
      push: (input) => {
        sent.push(input.commands);
        return Promise.resolve(answerAll(input.commands, "accepted"));
      },
    });

    expect(sent.map((commands) => commands.map(wireBytes))).toEqual([
      [PUSH_BATCH_TARGET_BYTES / 2, PUSH_BATCH_TARGET_BYTES / 2],
    ]);
  });
});

describe("a command the server did not process", () => {
  it("ends the run when nothing was dropped before it, and the commands stay pending", async () => {
    const { outbox, queue } = await setup();
    await queue(2, 1024);
    let requests = 0;

    const summary = await syncOutbox({
      outbox,
      push: (input) => {
        requests += 1;
        return Promise.resolve(
          answerAll(
            input.commands,
            requests === 1 ? "not_processed" : "accepted"
          )
        );
      },
    });

    expect(summary).toMatchObject({
      accepted: 0,
      notProcessed: 2,
      requests: 1,
    });
    expect((await outbox.snapshot()).commands.map((c) => c.status)).toEqual([
      "pending",
      "pending",
    ]);
  });
});
