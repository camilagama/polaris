import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  commandPayloadHashes,
  SyncPayloadHashUnavailableError,
  syncPayloadHashKeys,
} from "./payload-hash";

describe("the secret of the content hash", () => {
  it("refuses 31 bytes and takes 32", () => {
    expect(() =>
      syncPayloadHashKeys({ SYNC_PAYLOAD_HASH_SECRET: "c".repeat(31) })
    ).toThrow(SyncPayloadHashUnavailableError);
    expect(
      syncPayloadHashKeys({ SYNC_PAYLOAD_HASH_SECRET: "c".repeat(32) }).current
    ).toBe("c".repeat(32));
  });

  it("counts the floor in bytes, not in characters", () => {
    const sixteenCharactersOf32Bytes = "é".repeat(16);
    expect(
      syncPayloadHashKeys({
        SYNC_PAYLOAD_HASH_SECRET: sixteenCharactersOf32Bytes,
      }).current
    ).toBe(sixteenCharactersOf32Bytes);
  });

  // Rows already stored hold the HMAC under the whole secret: a retry only replays while it is computed the same way.
  it("stores the HMAC-SHA256 of the content under the whole secret", async () => {
    const secret = `${"a".repeat(32)}-tail-past-the-floor`;
    const text = '{"payload":{"name":"Ana"},"type":"customer.create"}';

    const { stored } = await commandPayloadHashes(text, {
      current: secret,
      previous: [],
    });

    expect(stored).toBe(
      createHmac("sha256", secret).update(text).digest("hex")
    );
  });
});
