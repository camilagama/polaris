import { ORPCError } from "@orpc/client";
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

/**
 * The limits of the push of the outbox: the batch that closes one byte above the target, the halving of a batch
 * refused with 413 when its size is odd, and what a run does with a command the server did not process: it ends when
 * nothing was dropped before it, and goes on when a customer edit was dropped before it.
 */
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
      capabilities: ["sale:create", "customer:update"],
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
  /** Queues one command per size; each payload is `{"note":"..."}`, 11 bytes besides the text. */
  const queue = async (sizes: number[]) => {
    for (const [index, bytes] of sizes.entries()) {
      // biome-ignore lint/performance/noAwaitInLoops: queued in order
      await outbox.enqueue({
        baseVersion: null,
        commandId: uuid(index + 1),
        deviceId,
        lease,
        organizationId,
        payload: { note: "x".repeat(bytes - 11) },
        type: "sale.confirm",
      });
    }
  };
  /** Queues `count` edits of a customer, the only command a run drops when the customer was anonymized. */
  const queueCustomerEdits = async (count: number) => {
    for (let n = 1; n <= count; n += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: queued in order
      await outbox.enqueue({
        baseVersion: null,
        commandId: uuid(n),
        deviceId,
        lease,
        organizationId,
        payload: { name: "x" },
        type: "customer.update",
      });
    }
  };
  return { outbox, queue, queueCustomerEdits };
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

const tooLarge = () => new ORPCError("PAYLOAD_TOO_LARGE", { status: 413 });

type Answer = "accepted" | "anonymized" | "not_processed";

/** The first request is answered one command at a time as `first` says; every later one accepts all it receives. */
function pushing(first: Answer[]) {
  const batches: string[][] = [];
  const push: PushFunction = (input) => {
    batches.push(input.commands.map((command) => command.commandId));
    if (batches.length > 4) {
      throw new Error("the run kept sending the same commands");
    }
    const answers = batches.length === 1 ? first : [];
    return Promise.resolve({
      results: input.commands.map(
        (command: PushCommandReadModel, index: number) => {
          const answer = answers[index] ?? "accepted";
          return {
            code: answer === "anonymized" ? "customer_anonymized" : null,
            commandId: command.commandId,
            replayed: false,
            result: null,
            status:
              answer === "anonymized"
                ? ("rejected" as const)
                : (answer as "accepted" | "not_processed"),
          };
        }
      ),
    });
  };
  return { batches, push };
}

/** How many bytes a command takes on the wire besides its payload, measured on one that is sent. */
async function overheadOfACommand() {
  const { outbox, queue } = await setup();
  await queue([1024]);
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
  it("leaves out a command that would take the batch one byte above the target", async () => {
    const overhead = await overheadOfACommand();
    const half = PUSH_BATCH_TARGET_BYTES / 2;
    const { outbox, queue } = await setup();
    await queue([half - overhead, half - overhead + 1]);
    const sent: PushCommandReadModel[][] = [];

    await syncOutbox({
      outbox,
      push: (input) => {
        sent.push(input.commands);
        return Promise.resolve(answerAll(input.commands, "accepted"));
      },
    });

    expect(sent.map((commands) => commands.map(wireBytes))).toEqual([
      [half],
      [half + 1],
    ]);
  });
});

describe("the batch refused with 413", () => {
  it.each([
    { accepts: 2, queued: 5, sent: [5, 2, 2, 1] },
    { accepts: 1, queued: 3, sent: [3, 1, 1, 1] },
    { accepts: 3, queued: 7, sent: [7, 3, 3, 1] },
  ])(
    "with $queued commands queued and $accepts accepted at a time, the next batch is half of the refused one, rounded down",
    async ({ accepts, queued, sent: expected }) => {
      const { outbox, queue } = await setup();
      await queue(Array.from({ length: queued }, () => 1024));
      const sent: number[] = [];

      const summary = await syncOutbox({
        outbox,
        push: (input) => {
          sent.push(input.commands.length);
          // A batch that does not shrink is a failure of the test, not a hang of the suite.
          if (sent.length > expected.length + 2) {
            return Promise.reject(new Error("the batch did not shrink"));
          }
          if (input.commands.length > accepts) {
            return Promise.reject(tooLarge());
          }
          return Promise.resolve(answerAll(input.commands, "accepted"));
        },
      });

      expect(sent).toEqual(expected);
      expect(summary).toMatchObject({ accepted: queued, rejected: 0 });
    }
  );
});

describe("a command the server did not process", () => {
  it("ends the run at the first request when nothing was dropped, instead of sending the same commands again and again", async () => {
    const { outbox, queue } = await setup();
    await queue([1024, 1024]);
    const MAX_REQUESTS = 3;
    let requests = 0;

    const summary = await syncOutbox({
      outbox,
      push: (input) => {
        requests += 1;
        // A run that does not end is a failure of the test, not a hang of the suite.
        if (requests > MAX_REQUESTS) {
          return Promise.reject(new Error("the run did not end"));
        }
        return Promise.resolve(answerAll(input.commands, "not_processed"));
      },
    });

    expect(requests).toBe(1);
    expect(summary).toMatchObject({ notProcessed: 2, requests: 1 });
    expect((await outbox.snapshot()).commands.map((c) => c.status)).toEqual([
      "pending",
      "pending",
    ]);
  });

  it("goes out in the next request when the drop came before it", async () => {
    const { outbox, queueCustomerEdits } = await setup();
    await queueCustomerEdits(2);
    const { batches, push } = pushing(["anonymized", "not_processed"]);

    const summary = await syncOutbox({ outbox, push });

    expect(batches).toEqual([[uuid(1), uuid(2)], [uuid(2)]]);
    expect(summary).toMatchObject({
      accepted: 1,
      discarded: 1,
      notProcessed: 1,
      rejected: 0,
      requests: 2,
    });
    expect(await outbox.snapshot()).toMatchObject({ pending: 0, rejected: 0 });
  });

  it("ends the run at a command not processed before the drop and leaves the one after the drop for the next run", async () => {
    const { outbox, queueCustomerEdits } = await setup();
    await queueCustomerEdits(3);
    const { batches, push } = pushing([
      "not_processed",
      "anonymized",
      "not_processed",
    ]);

    const summary = await syncOutbox({ outbox, push });

    expect(batches).toEqual([[uuid(1), uuid(2), uuid(3)]]);
    expect(summary).toMatchObject({
      accepted: 0,
      discarded: 1,
      notProcessed: 2,
      requests: 1,
    });
    const left = await outbox.snapshot();
    expect(left).toMatchObject({ pending: 2, rejected: 0 });
    expect(left.commands.map((command) => command.commandId)).toEqual([
      uuid(1),
      uuid(3),
    ]);
  });
});
