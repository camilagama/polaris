import { describe, expect, it } from "vitest";
import { normalizeReceiveStockInput } from "./receive-stock";

describe("receiveStock identifies the variant in lowercase", () => {
  it("lowercases the variant id like the command id", () => {
    const normalized = normalizeReceiveStockInput({
      commandId: "0199C2D0-0000-7000-8000-0000000000A1",
      commandVersion: 1,
      occurredOn: "2026-10-24",
      quantity: 2,
      unitCost: "7",
      variantId: "0199C2D0-0000-7000-8000-0000000000B2",
    });

    expect(normalized.variantId).toBe("0199c2d0-0000-7000-8000-0000000000b2");
    expect(normalized.commandId).toBe("0199c2d0-0000-7000-8000-0000000000a1");
  });
});
