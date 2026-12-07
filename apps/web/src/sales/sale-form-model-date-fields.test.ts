import { describe, expect, it } from "vitest";
import {
  createBlankSaleForm,
  joinSaleDate,
  type SaleFormState,
  saleExtrasSummary,
  saleTimeIsWellFormed,
  splitSaleDate,
  validateSaleDate,
} from "./sale-form-model";

const blank = () => createBlankSaleForm(() => "line-1");

function typedOn(occurredAtLocal: string): SaleFormState {
  return { ...blank(), occurredAtLocal };
}

describe("the date of the sale typed in two fields and kept as one text", () => {
  it("is split with the time first when no day was typed yet", () => {
    expect(splitSaleDate("T09:30")).toEqual({ day: "", time: "09:30" });
  });

  it.each([
    [
      "two fields with spaces around them",
      " 2026-10-14 ",
      " 09:30 ",
      "2026-10-14T09:30",
    ],
    ["two fields with only spaces", "  ", "  ", ""],
  ])("is joined from %s", (_label, day, time, joined) => {
    expect(joinSaleDate(day, time)).toBe(joined);
  });
});

describe("the closed line of the date and adjustments", () => {
  it.each([
    [
      "a day that is not whole yet",
      "2026-10T09:30",
      "2026-10, 09:30 · Sem ajuste",
    ],
    [
      "a time typed as digits with spaces",
      "2026-10-14T 930 ",
      "14/10/2026, 09:30 · Sem ajuste",
    ],
  ])("reads %s", (_label, occurredAtLocal, text) => {
    expect(saleExtrasSummary(typedOn(occurredAtLocal), false)).toBe(text);
  });
});

describe("the shape of a typed time", () => {
  it("accepts an hour and minutes with spaces around them", () => {
    expect(saleTimeIsWellFormed(" 9:30 ")).toBe(true);
  });
});

describe("the latest moment a sale date may have", () => {
  const now = new Date(2026, 9, 14, 12, 0, 0, 0);

  it("accepts a moment exactly the clock-skew tolerance ahead and refuses one minute more", () => {
    expect(validateSaleDate("2026-10-14T12:05", now).error).toBeNull();
    expect(validateSaleDate("2026-10-14T12:06", now).error).toBe(
      "A data e hora da venda não podem estar no futuro."
    );
  });
});
