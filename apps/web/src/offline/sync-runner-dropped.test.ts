import type { PushCommandReadModel } from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import { type PushFunction, syncOutbox } from "./sync-runner";

/**
 * What the run does with a command the server did not process when a customer edit was dropped in the same batch:
 * the drop frees the queue, so what came after it goes out next; a command not processed before the drop still ends
 * the run. The answers are written by hand, the outbox is in memory, and nothing here depends on the clock.
 */
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const organizationId = "org-1";
const userId = "user-1";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function queueOf(count: number) {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["customer:update"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(issuedAt.getTime() + 72 * 3_600_000),
      grantId: uuid(900),
      issuedAt,
      organizationId,
      userId,
    }),
    { id: "k1", secret: "s".repeat(40) }
  );
  const outbox = new Outbox({
    deviceId,
    now: () => new Date(issuedAt.getTime() + 3_600_000),
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId,
  });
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
  return outbox;
}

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

describe("a command not processed next to a dropped customer edit", () => {
  it("goes out in the next request when the drop came before it", async () => {
    const outbox = await queueOf(2);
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
    const outbox = await queueOf(3);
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
