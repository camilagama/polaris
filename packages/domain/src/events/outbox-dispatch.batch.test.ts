import { describe, expect, it } from "vitest";
import { OUTBOX_DISPATCH_BATCH } from "./outbox-dispatch";

describe("the dispatch batch", () => {
  it("is 25 events per run", () => {
    expect(OUTBOX_DISPATCH_BATCH).toBe(25);
  });
});
