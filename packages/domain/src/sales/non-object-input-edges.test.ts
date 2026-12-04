import { describe, expect, it } from "vitest";
import {
  CANCEL_SALE_COMMAND_VERSION,
  InvalidSaleCancellationError,
  normalizeCancelSaleCommand,
  UnsupportedSaleCancellationCommandVersionError,
} from "./sale-cancellation";
import {
  calculateSaleAdjustments,
  InvalidSaleAdjustmentError,
} from "./sale-adjustments";

const items = [{ chargedUnitPrice: "100.00", quantity: 1 }];

function calculate(adjustment: unknown) {
  return calculateSaleAdjustments({
    adjustments: [adjustment],
    items,
  } as unknown as Parameters<typeof calculateSaleAdjustments>[0]);
}

function withProps<T extends object>(props: T) {
  return Object.assign(() => undefined, props);
}

describe("sale adjustment that is not an object", () => {
  it.each([
    ["a string", "discount"],
    ["a number", 10],
    ["a boolean", true],
    ["null", null],
  ])("refuses an adjustment that is %s", (_label, adjustment) => {
    expect(() => calculate(adjustment)).toThrow(InvalidSaleAdjustmentError);
  });

  it("refuses a function even when it carries a valid kind and value", () => {
    const adjustment = withProps({
      kind: "freight",
      value: { amount: "5.00", type: "fixed" },
    });
    expect(() => calculate(adjustment)).toThrow(InvalidSaleAdjustmentError);
  });
});

describe("sale adjustment value that is not an object", () => {
  it.each([
    ["a string", "10.00"],
    ["a number", 10],
    ["a boolean", true],
    ["null", null],
  ])("refuses a value that is %s", (_label, value) => {
    expect(() => calculate({ kind: "freight", value })).toThrow(
      InvalidSaleAdjustmentError
    );
  });

  it("refuses a function value even when it carries a valid type and amount", () => {
    const value = withProps({ amount: "5.00", type: "fixed" });
    expect(() => calculate({ kind: "freight", value })).toThrow(
      InvalidSaleAdjustmentError
    );
  });
});

describe("cancel sale command that is not an object", () => {
  it.each([
    ["a string", "cancel"],
    ["a number", 1],
    ["a boolean", true],
    ["null", null],
  ])(
    "refuses an input that is %s as an invalid cancellation, not a version error",
    (_label, value) => {
      const run = () =>
        normalizeCancelSaleCommand(
          value as unknown as Parameters<typeof normalizeCancelSaleCommand>[0]
        );
      expect(run).toThrow(InvalidSaleCancellationError);
      expect(run).not.toThrow(UnsupportedSaleCancellationCommandVersionError);
    }
  );

  it("refuses a function even when it carries a valid command", () => {
    const command = withProps({
      commandId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a11",
      commandVersion: CANCEL_SALE_COMMAND_VERSION,
      saleId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a12",
    });
    expect(() =>
      normalizeCancelSaleCommand(
        command as unknown as Parameters<typeof normalizeCancelSaleCommand>[0]
      )
    ).toThrow(InvalidSaleCancellationError);
  });
});
