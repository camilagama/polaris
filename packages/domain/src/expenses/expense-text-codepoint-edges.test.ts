import { describe, expect, it } from "vitest";
import {
  InvalidExpenseError,
  MAX_EXPENSE_DESCRIPTION_LENGTH,
  MAX_EXPENSE_PAYEE_LENGTH,
  normalizeExpense,
} from "./expense";

const emoji = "😀";

const base = {
  amount: "10.00",
  competenceOn: "2026-10-14",
  description: "Aluguel",
};

describe("the expense text limits count code points", () => {
  it("accepts a description of exactly the limit made of characters outside the BMP", () => {
    const description = emoji.repeat(MAX_EXPENSE_DESCRIPTION_LENGTH);
    expect(description.length).toBe(MAX_EXPENSE_DESCRIPTION_LENGTH * 2);
    expect(normalizeExpense({ ...base, description }).description).toBe(
      description
    );
  });

  it("refuses a description one code point past the limit", () => {
    const description = emoji.repeat(MAX_EXPENSE_DESCRIPTION_LENGTH + 1);
    expect(() => normalizeExpense({ ...base, description })).toThrow(
      InvalidExpenseError
    );
  });

  it("accepts a payee of exactly the limit made of characters outside the BMP", () => {
    const payee = emoji.repeat(MAX_EXPENSE_PAYEE_LENGTH);
    expect(payee.length).toBe(MAX_EXPENSE_PAYEE_LENGTH * 2);
    expect(normalizeExpense({ ...base, payee }).payee).toBe(payee);
  });

  it("refuses a payee one code point past the limit", () => {
    const payee = emoji.repeat(MAX_EXPENSE_PAYEE_LENGTH + 1);
    expect(() => normalizeExpense({ ...base, payee })).toThrow(
      InvalidExpenseError
    );
  });
});

describe("the expense text limits count after trimming", () => {
  it("accepts a description at the limit with spaces at both ends and stores it trimmed", () => {
    const description = "d".repeat(MAX_EXPENSE_DESCRIPTION_LENGTH);
    expect(
      normalizeExpense({ ...base, description: `   ${description}   ` })
        .description
    ).toBe(description);
  });

  it("accepts a payee at the limit with spaces at both ends and stores it trimmed", () => {
    const payee = "p".repeat(MAX_EXPENSE_PAYEE_LENGTH);
    expect(normalizeExpense({ ...base, payee: `   ${payee}   ` }).payee).toBe(
      payee
    );
  });

  it("still refuses a trimmed description past the limit", () => {
    const description = "d".repeat(MAX_EXPENSE_DESCRIPTION_LENGTH + 1);
    expect(() =>
      normalizeExpense({ ...base, description: ` ${description} ` })
    ).toThrow(InvalidExpenseError);
  });
});
