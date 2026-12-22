// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

async function loadFreshModule() {
  vi.resetModules();
  return await import("./legal-acceptance");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("the legal acceptance flag at page load", () => {
  it("is not required before any call was refused", async () => {
    const legal = await loadFreshModule();
    expect(legal.isLegalAcceptanceRequired()).toBe(false);
  });
});

describe("useLegalAcceptanceRequired", () => {
  it("follows the flag: shows it once a call is refused and drops it when the acceptance is announced", async () => {
    const legal = await loadFreshModule();
    const required = renderHook(() => legal.useLegalAcceptanceRequired());
    expect(required.result.current).toBe(false);

    act(() => legal.markLegalAcceptanceRequired());
    expect(required.result.current).toBe(true);

    act(() => legal.announceLegalAcceptance());
    expect(required.result.current).toBe(false);
  });
});

describe("a browser that refuses to open a BroadcastChannel", () => {
  it("still records the acceptance here instead of throwing at the caller", async () => {
    class BlockedChannel {
      constructor() {
        throw new Error("blocked");
      }
    }
    vi.stubGlobal("BroadcastChannel", BlockedChannel);
    const legal = await loadFreshModule();

    legal.markLegalAcceptanceRequired();
    expect(legal.isLegalAcceptanceRequired()).toBe(true);

    expect(() => legal.announceLegalAcceptance()).not.toThrow();
    expect(legal.isLegalAcceptanceRequired()).toBe(false);
  });
});
