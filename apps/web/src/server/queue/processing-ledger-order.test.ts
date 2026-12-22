import { describe, expect, it } from "vitest";
import {
  createInMemoryProcessingLedger,
  type ProcessingKey,
} from "./processing-ledger";

const EVENT = "0199a1b2-c3d4-7e5f-9a6b-7c8d9e0f1a2c";

function keyOf(name: string): ProcessingKey {
  return {
    attempt: 1,
    eventId: EVENT,
    idempotencyKey: name,
    organizationId: "org_1",
    type: "data_export.requested",
  };
}

describe("which done key the in-memory ledger forgets first", () => {
  it("is the one recorded longest ago: recording a key again makes it the newest", async () => {
    const ledger = createInMemoryProcessingLedger(() => 0);
    for (let index = 0; index < 2000; index += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: the keys are recorded one after the other
      await ledger.complete(keyOf(`k${index}`));
    }
    await ledger.complete(keyOf("k0"));
    await ledger.complete(keyOf("k2000"));

    expect(await ledger.claim(keyOf("k0"), 60)).toEqual({ result: "done" });
    expect(await ledger.claim(keyOf("k1"), 60)).toMatchObject({
      result: "claimed",
    });
  });
});
