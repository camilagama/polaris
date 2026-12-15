import { describe, expect, it } from "vitest";
import {
  InvalidSaleReturnError,
  normalizeReturnSaleCommand,
  type ReturnSaleCommandInput,
} from "./sale-return";

function command(
  reasonCode: string | null,
  reasonNote: string | null
): ReturnSaleCommandInput {
  return {
    commandId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a11",
    commandVersion: 1,
    items: [{ position: 0, restockedQuantity: 1, returnedQuantity: 2 }],
    reasonCode,
    reasonNote,
    saleId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a12",
  };
}

describe("a return note made only of blanks", () => {
  it("does not stand for the description that the reason 'Outro' asks for", () => {
    expect(() =>
      normalizeReturnSaleCommand(command("other", "   \n\t "))
    ).toThrow(InvalidSaleReturnError);
    expect(() => normalizeReturnSaleCommand(command("other", ""))).toThrow(
      InvalidSaleReturnError
    );
  });

  it("is dropped, as no note, when the reason is a listed one", () => {
    expect(
      normalizeReturnSaleCommand(command("defective", "   ")).reasonNote
    ).toBeNull();
  });

  it("is dropped, as no note, when there is no reason at all", () => {
    expect(
      normalizeReturnSaleCommand(command(null, "  ")).reasonNote
    ).toBeNull();
  });
});
