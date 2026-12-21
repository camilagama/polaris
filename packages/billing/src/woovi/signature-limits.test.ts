import { describe, expect, it } from "vitest";
import { MAX_WOOVI_WEBHOOK_BYTES } from "./signature";

describe("MAX_WOOVI_WEBHOOK_BYTES", () => {
  it("is 64 KiB, the size the route refuses above", () => {
    expect(MAX_WOOVI_WEBHOOK_BYTES).toBe(65_536);
  });
});
