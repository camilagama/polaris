import { describe, expect, it } from "vitest";
import {
  calculateSaleAdjustments,
  InvalidSaleAdjustmentError,
  type SaleAdjustmentCalculationInput,
  SaleAdjustmentLimitError,
} from "./sale-adjustments";

const ONE_ITEM = [{ chargedUnitPrice: "10.00", quantity: 1 }];

// each input makes the money module throw one of its own errors; the calculation must hand the caller its own
// error (the sale screen and the sale confirmation read `code`), never the raw one from the money module
const MALFORMED: readonly (readonly [
  string,
  SaleAdjustmentCalculationInput,
])[] = [
  [
    "a unit price that is not an amount",
    { adjustments: [], items: [{ chargedUnitPrice: "abc", quantity: 1 }] },
  ],
  [
    "a unit price with three decimal places",
    { adjustments: [], items: [{ chargedUnitPrice: "1.001", quantity: 1 }] },
  ],
  [
    "a quantity of zero",
    { adjustments: [], items: [{ chargedUnitPrice: "1.00", quantity: 0 }] },
  ],
  [
    "a fractional quantity",
    { adjustments: [], items: [{ chargedUnitPrice: "1.00", quantity: 1.5 }] },
  ],
  [
    "a fixed amount with three decimal places",
    {
      adjustments: [
        { kind: "freight", value: { amount: "1.001", type: "fixed" } },
      ],
      items: ONE_ITEM,
    },
  ],
  [
    "a percentage that is not a number",
    {
      adjustments: [
        { kind: "discount", value: { percentage: "abc", type: "percentage" } },
      ],
      items: ONE_ITEM,
    },
  ],
  [
    "a percentage above one hundred",
    {
      adjustments: [
        { kind: "discount", value: { percentage: "101", type: "percentage" } },
      ],
      items: ONE_ITEM,
    },
  ],
];

describe("calculateSaleAdjustments translates the errors of the money module", () => {
  it.each(MALFORMED)(
    "refuses %s as an invalid sale adjustment",
    (_name, input) => {
      let thrown: unknown;
      try {
        calculateSaleAdjustments(input);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(InvalidSaleAdjustmentError);
      expect((thrown as InvalidSaleAdjustmentError).code).toBe(
        "invalid_sale_adjustment"
      );
    }
  );

  it("names the limit when an amount grows past what the money module holds", () => {
    expect(() =>
      calculateSaleAdjustments({
        adjustments: [],
        items: [{ chargedUnitPrice: "999999999999999.99", quantity: 99_999 }],
      })
    ).toThrow(SaleAdjustmentLimitError);
    expect(() =>
      calculateSaleAdjustments({
        adjustments: [
          {
            kind: "freight",
            value: { amount: "99999999999999999999.99", type: "fixed" },
          },
        ],
        items: ONE_ITEM,
      })
    ).toThrow(SaleAdjustmentLimitError);
  });
});
