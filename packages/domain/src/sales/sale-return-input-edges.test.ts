import { describe, expect, it } from "vitest";
import {
  InvalidSaleReturnError,
  normalizeReturnSaleCommand,
  RETURN_SALE_COMMAND_VERSION,
  type ReturnSaleCommandInput,
} from "./sale-return";

const command = (overrides: Record<string, unknown>) =>
  ({
    commandId: "0199c2d0-0000-7000-8000-0000000000c1",
    commandVersion: RETURN_SALE_COMMAND_VERSION,
    items: [{ position: 0, restockedQuantity: 0, returnedQuantity: 1 }],
    saleId: "0199c2d0-0000-7000-8000-0000000000a1",
    ...overrides,
  }) as unknown as ReturnSaleCommandInput;

describe("the input of a return command", () => {
  it("takes a null note as no note, with or without a reason", () => {
    expect(
      normalizeReturnSaleCommand(command({ reasonNote: null })).reasonNote
    ).toBeNull();
    expect(
      normalizeReturnSaleCommand(
        command({ reasonCode: "defective", reasonNote: null })
      )
    ).toMatchObject({ reasonCode: "defective", reasonNote: null });
  });

  it.each([
    ["text", "abc"],
    ["an object", {}],
  ])(
    "is refused as an invalid return when the items are %s",
    (_name, items) => {
      expect(() => normalizeReturnSaleCommand(command({ items }))).toThrow(
        InvalidSaleReturnError
      );
    }
  );
});
