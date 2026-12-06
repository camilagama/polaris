import { describe, expect, it } from "vitest";
import {
  InvalidSaleReturnError,
  normalizeReturnSaleCommand,
  RETURN_SALE_COMMAND_VERSION,
  type ReturnSaleCommandInput,
} from "./sale-return";

/**
 * What the return command says about a body that is not an object, and about a line of the return that is not one:
 * the answer is the refusal of a return that is not valid, never a failure of the code reading it. The commands are
 * written by hand.
 */
const command = (overrides: Record<string, unknown>) =>
  ({
    commandId: "0199c2d0-0000-7000-8000-0000000000c1",
    commandVersion: RETURN_SALE_COMMAND_VERSION,
    items: [{ position: 0, restockedQuantity: 0, returnedQuantity: 1 }],
    saleId: "0199c2d0-0000-7000-8000-0000000000a1",
    ...overrides,
  }) as unknown as ReturnSaleCommandInput;

describe("a return command that is not valid", () => {
  it.each([
    ["nothing", null],
    ["text", "devolver"],
  ])("is refused as an invalid return when the body is %s", (_name, body) => {
    expect(() =>
      normalizeReturnSaleCommand(body as unknown as ReturnSaleCommandInput)
    ).toThrow(InvalidSaleReturnError);
  });

  it("is refused as an invalid return when a line is nothing", () => {
    expect(() =>
      normalizeReturnSaleCommand(command({ items: [null] }))
    ).toThrow(InvalidSaleReturnError);
  });
});
