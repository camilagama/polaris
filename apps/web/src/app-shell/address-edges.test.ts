// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replaceAddress, useAddress } from "./address";

const ADDRESS_EVENT = "polaris:address";

const listeners: (() => void)[] = [];

function listenToAddressEvents() {
  const listener = vi.fn();
  window.addEventListener(ADDRESS_EVENT, listener);
  listeners.push(() => window.removeEventListener(ADDRESS_EVENT, listener));
  return listener;
}

beforeEach(() => {
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  cleanup();
  for (const stop of listeners.splice(0)) {
    stop();
  }
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("replaceAddress", () => {
  it("does not touch the history nor tell the shell when the address is the one of now", () => {
    window.history.replaceState({}, "", "/conta?aba=senha#topo");
    const replaceState = vi.spyOn(window.history, "replaceState");
    const events = listenToAddressEvents();

    replaceAddress("/conta?aba=senha#topo");

    expect(replaceState).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
  });

  it("rewrites the entry once and tells the shell once when the address changes", () => {
    window.history.replaceState({}, "", "/conta?aba=senha");
    const replaceState = vi.spyOn(window.history, "replaceState");
    const events = listenToAddressEvents();

    replaceAddress("/conta?aba=dados");

    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(replaceState).toHaveBeenCalledWith(
      expect.anything(),
      "",
      "/conta?aba=dados"
    );
    expect(events).toHaveBeenCalledTimes(1);
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      "/conta?aba=dados"
    );
  });
});

describe("useAddress", () => {
  it("splits the pathname from the query", () => {
    window.history.replaceState({}, "", "/products?x=1");
    const { result } = renderHook(() => useAddress());
    expect(result.current).toEqual({ pathname: "/products", search: "?x=1" });
  });

  it("gives an empty search when the address has no query", () => {
    window.history.replaceState({}, "", "/products");
    const { result } = renderHook(() => useAddress());
    expect(result.current).toEqual({ pathname: "/products", search: "" });
  });

  it("follows a replaceAddress of the page", () => {
    window.history.replaceState({}, "", "/conta");
    const { result } = renderHook(() => useAddress());
    expect(result.current).toEqual({ pathname: "/conta", search: "" });

    act(() => {
      replaceAddress("/conta?aba=senha");
    });

    expect(result.current).toEqual({
      pathname: "/conta",
      search: "?aba=senha",
    });
  });
});
