import { describe, expect, it } from "vitest";
import {
  InvalidWriteOffStockInputError,
  normalizeWriteOffStockInput,
} from "./write-off-stock";

const variantId = "0199c2d0-0000-7000-8000-00000000000a";
const commandId = "0199c2d0-0000-7000-8000-00000000000b";

const validInput = {
  commandId,
  commandVersion: 1,
  occurredOn: "2026-10-09",
  quantity: 2,
  reasonCode: "damaged",
  variantId,
};

describe("writeOffStock command identity", () => {
  it.each(["not-a-uuid", "", "0199c2d0-0000-7000-8000-00000000000"])(
    "rejects the command id %j",
    (invalidCommandId) => {
      expect(() =>
        normalizeWriteOffStockInput({
          ...validInput,
          commandId: invalidCommandId,
        })
      ).toThrow(InvalidWriteOffStockInputError);
    }
  );

  it("returns the command id and the variant id in lower case", () => {
    const normalized = normalizeWriteOffStockInput({
      ...validInput,
      commandId: commandId.toUpperCase(),
      variantId: variantId.toUpperCase(),
    });

    expect(normalized.commandId).toBe(commandId);
    expect(normalized.variantId).toBe(variantId);
  });
});
