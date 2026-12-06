import { describe, expect, it } from "vitest";
import {
  createInMemoryProcessingLedger,
  type ProcessingKey,
} from "./processing-ledger";

/**
 * Two edges of the in-memory ledger that keeps an event from being processed twice: the dispatch attempt it keeps
 * when a lease ended and another attempt took the key over, and how many keys it remembers before it forgets the
 * oldest one that is done. The clock is a number the test moves; nothing here waits.
 */
const EVENT = "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2c";

function keyOf(name: string, attempt = 1): ProcessingKey {
  return {
    attempt,
    eventId: EVENT,
    idempotencyKey: name,
    organizationId: "org_1",
    type: "data_export.requested",
  };
}

describe("the attempt the ledger keeps for a key", () => {
  it("is the highest one seen, even when a lower attempt takes the key after a lease ended", async () => {
    let now = 0;
    const ledger = createInMemoryProcessingLedger(() => now);

    await ledger.claim(keyOf("k", 3), 60);
    now = 61_000;
    expect(await ledger.claim(keyOf("k", 1), 60)).toMatchObject({
      result: "claimed",
    });
    await ledger.complete(keyOf("k", 1));

    expect(await ledger.claim(keyOf("k", 2), 60)).toEqual({ result: "done" });
  });
});

describe("how many keys the ledger remembers", () => {
  it("still knows the oldest of 2000 done keys", async () => {
    const ledger = createInMemoryProcessingLedger(() => 0);
    for (let index = 0; index < 2000; index += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: the keys are recorded one after the other
      await ledger.complete(keyOf(`k${index}`));
    }

    expect(await ledger.claim(keyOf("k0"), 60)).toEqual({ result: "done" });
  });
});
