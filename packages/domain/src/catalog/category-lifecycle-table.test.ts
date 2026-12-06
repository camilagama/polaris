import { describe, expect, it } from "vitest";
import {
  type CategoryLifecycle,
  type CategoryLifecycleAction,
  CategoryLifecycleError,
  transitionCategoryLifecycle,
} from "./category";

/**
 * Every pair of (lifecycle, action) of a category, in one table: what changes, what stays as it is (and so is not
 * written again) and what a deleted category refuses.
 */
const TABLE: readonly [
  CategoryLifecycle,
  CategoryLifecycleAction,
  CategoryLifecycle | "refused",
  boolean,
][] = [
  ["active", "archive", "archived", true],
  ["active", "restore", "active", false],
  ["active", "delete", "deleted", true],
  ["archived", "archive", "archived", false],
  ["archived", "restore", "active", true],
  ["archived", "delete", "deleted", true],
  ["deleted", "archive", "refused", false],
  ["deleted", "restore", "refused", false],
  ["deleted", "delete", "deleted", false],
];

describe("the lifecycle of a category, for every action", () => {
  it.each(TABLE)(
    "%s + %s → %s (changed: %s)",
    (lifecycle, action, expected, changed) => {
      if (expected === "refused") {
        expect(() => transitionCategoryLifecycle(lifecycle, action)).toThrow(
          CategoryLifecycleError
        );
        return;
      }
      expect(transitionCategoryLifecycle(lifecycle, action)).toEqual({
        changed,
        lifecycle: expected,
      });
    }
  );
});
