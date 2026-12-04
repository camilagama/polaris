import { describe, expect, it } from "vitest";
import { MAX_INVENTORY_QUANTITY } from "../inventory/inventory";
import {
  type ConfirmSaleCommandInput,
  InvalidConfirmSaleCommandError,
  normalizeConfirmSaleCommand,
} from "./confirm-sale";

const command = (
  recordedAt: string,
  overrides: Partial<ConfirmSaleCommandInput> = {}
): ConfirmSaleCommandInput => ({
  adjustments: [],
  commandId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a11",
  commandVersion: 1,
  items: [
    {
      chargedUnitPrice: "89.90",
      listedUnitPrice: "100",
      quantity: 2,
      variantId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a21",
    },
  ],
  occurredAt: "2026-10-13T15:30:00-03:00",
  payment: { anticipationRequested: false, method: "cash" },
  paymentProfile: null,
  recordedAt,
  ...overrides,
});

const now = new Date("2026-10-14T00:00:00Z");

describe("the years a sale instant can have, at the edges", () => {
  it.each(["1900-01-01T00:00:00Z", "2200-12-31T23:59:59Z"])(
    "takes the instant %s",
    (instant) => {
      expect(
        normalizeConfirmSaleCommand(
          command(instant),
          now
        ).recordedAt?.toISOString()
      ).toBe(new Date(instant).toISOString());
    }
  );

  it.each(["1899-12-31T23:59:59Z", "2201-01-01T00:00:00Z"])(
    "refuses the instant %s",
    (instant) => {
      expect(() => normalizeConfirmSaleCommand(command(instant), now)).toThrow(
        InvalidConfirmSaleCommandError
      );
    }
  );
});

describe("the items and the profile of a sale command, at the edges", () => {
  const recordedAt = "2026-10-13T15:30:00-03:00";
  const item = {
    chargedUnitPrice: "10.00",
    listedUnitPrice: "10.00",
    quantity: 1,
    variantId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a21",
  };

  it("refuses a null command", () => {
    expect(() => normalizeConfirmSaleCommand(null as never, now)).toThrow(
      InvalidConfirmSaleCommandError
    );
  });

  it("refuses a null item", () => {
    expect(() =>
      normalizeConfirmSaleCommand(
        command(recordedAt, { items: [null as never] }),
        now
      )
    ).toThrow(InvalidConfirmSaleCommandError);
  });

  it("takes exactly the maximum quantity of an item, and refuses one more", () => {
    expect(
      normalizeConfirmSaleCommand(
        command(recordedAt, {
          items: [{ ...item, quantity: MAX_INVENTORY_QUANTITY }],
        }),
        now
      ).items[0]?.quantity
    ).toBe(2_147_483_647);
    expect(() =>
      normalizeConfirmSaleCommand(
        command(recordedAt, {
          items: [{ ...item, quantity: MAX_INVENTORY_QUANTITY + 1 }],
        }),
        now
      )
    ).toThrow(InvalidConfirmSaleCommandError);
  });

  it("takes a payment profile at version 1", () => {
    expect(
      normalizeConfirmSaleCommand(
        command(recordedAt, {
          paymentProfile: {
            expectedVersion: 1,
            id: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a41",
          },
        }),
        now
      ).paymentProfile
    ).toEqual({
      expectedVersion: 1,
      id: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a41",
    });
  });
});
