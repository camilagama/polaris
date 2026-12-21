import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  InvalidExpenseCategoryError,
  MAX_EXPENSE_CATEGORY_NAME_LENGTH,
  normalizeExpenseCategoryName,
  transitionExpenseLifecycle,
} from "./expense";

describe("voiding an expense without saying when", () => {
  const now = new Date("2026-10-14T15:30:00.000Z");

  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stamps the void with the current instant", () => {
    const transition = transitionExpenseLifecycle(null, "void");

    expect(transition.changed).toBe(true);
    expect(transition.voidedAt?.toISOString()).toBe(now.toISOString());
  });
});

describe("the category name limit counts code points", () => {
  const emoji = "😀";

  it("accepts a name of exactly the limit made of characters outside the BMP", () => {
    const name = emoji.repeat(MAX_EXPENSE_CATEGORY_NAME_LENGTH);
    expect(name.length).toBe(MAX_EXPENSE_CATEGORY_NAME_LENGTH * 2);

    expect(normalizeExpenseCategoryName(name)).toBe(name);
  });

  it("refuses a name one code point past the limit", () => {
    const name = emoji.repeat(MAX_EXPENSE_CATEGORY_NAME_LENGTH + 1);

    expect(() => normalizeExpenseCategoryName(name)).toThrow(
      InvalidExpenseCategoryError
    );
  });
});
