import { describe, expect, it } from "vitest";
import {
  InvalidExpenseError,
  MAX_EXPENSE_DESCRIPTION_LENGTH,
  MAX_EXPENSE_PAYEE_LENGTH,
  normalizeExpense,
} from "./expense";

const expense = {
  amount: "10.00",
  competenceOn: "2026-10-09",
  description: "Aluguel",
};

describe("the longest text of an expense", () => {
  it("takes a description of exactly 200 characters, and refuses one of 201", () => {
    expect(MAX_EXPENSE_DESCRIPTION_LENGTH).toBe(200);
    expect(
      normalizeExpense({ ...expense, description: "d".repeat(200) }).description
    ).toHaveLength(200);
    expect(() =>
      normalizeExpense({ ...expense, description: "d".repeat(201) })
    ).toThrow(InvalidExpenseError);
  });

  it("takes a payee of exactly 120 characters, and refuses one of 121", () => {
    expect(MAX_EXPENSE_PAYEE_LENGTH).toBe(120);
    expect(
      normalizeExpense({ ...expense, payee: "p".repeat(120) }).payee
    ).toHaveLength(120);
    expect(() =>
      normalizeExpense({ ...expense, payee: "p".repeat(121) })
    ).toThrow(InvalidExpenseError);
  });
});
