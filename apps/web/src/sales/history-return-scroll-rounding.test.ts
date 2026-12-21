import { describe, expect, it } from "vitest";
import {
  armHistoryReturn,
  readHistoryReturn,
  rememberHistoryReturn,
} from "./history-return";

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    removeItem: (key: string) => map.delete(key),
    setItem: (key: string, value: string) => map.set(key, value),
  };
}

const NONE = { customer: "", from: "", query: "", status: "", to: "" };

function scrollGivenBack(scrollY: number): number | undefined {
  const store = fakeStorage();
  rememberHistoryReturn(store, "org-1", "sale-1", {
    filters: NONE,
    scrollY,
  });
  armHistoryReturn(store, "sale-1");
  return readHistoryReturn(store, "org-1")?.scrollY;
}

describe("the scroll the Histórico gives back", () => {
  it("rounds a fractional scroll to the nearest pixel, up from the half", () => {
    expect(scrollGivenBack(640.6)).toBe(641);
    expect(scrollGivenBack(640.5)).toBe(641);
  });

  it("rounds a fractional scroll down below the half", () => {
    expect(scrollGivenBack(640.4)).toBe(640);
  });
});
