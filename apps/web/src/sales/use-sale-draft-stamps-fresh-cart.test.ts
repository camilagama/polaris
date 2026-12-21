// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBlankSaleForm } from "./sale-form-model";
import { useSaleDraftStamps } from "./use-sale-draft-stamps";

const START = "2026-11-11T02:00:00.000Z";
const CHANGED = "2026-11-11T02:50:00.000Z";
const OPENED = new Date("2026-11-11T08:40:00.000Z");
const LATER = new Date("2026-11-11T08:45:00.000Z");

function restoredDraft() {
  return {
    form: createBlankSaleForm(() => "draft-1"),
    startedAt: START,
    updatedAt: CHANGED,
  };
}

describe("the stamps of a cart that starts after the previous one was cleared", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: OPENED, toFake: ["Date"] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("does not carry the old cart's updatedAt into the next cart", () => {
    const { result } = renderHook(() => useSaleDraftStamps(restoredDraft()));

    act(() => result.current.reset());

    expect(result.current.stamp()).toEqual({
      startedAt: OPENED.toISOString(),
      updatedAt: OPENED.toISOString(),
    });
  });

  it("stamps a new cart that was never marked as edited with the moment of the stamp", () => {
    const { result } = renderHook(() => useSaleDraftStamps(null));

    expect(result.current.stamp()).toEqual({
      startedAt: OPENED.toISOString(),
      updatedAt: OPENED.toISOString(),
    });
  });

  it("starts the cart at its first change, not at the first time it is written", () => {
    const { result } = renderHook(() => useSaleDraftStamps(null));

    act(() => result.current.markEdited());
    vi.setSystemTime(LATER);

    expect(result.current.stamp()).toEqual({
      startedAt: OPENED.toISOString(),
      updatedAt: OPENED.toISOString(),
    });
  });
});
