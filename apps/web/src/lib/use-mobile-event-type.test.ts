// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useMediaQuery } from "@/lib/use-mobile";

const QUERY = "(max-width: 767px)";

type Listener = () => void;

const originalMatchMedia = window.matchMedia;
let matches = false;
const listenersByType = new Map<string, Set<Listener>>();

function listenersOf(type: string): Set<Listener> {
  let listeners = listenersByType.get(type);
  if (!listeners) {
    listeners = new Set();
    listenersByType.set(type, listeners);
  }
  return listeners;
}

function resizeWindow(next: boolean) {
  matches = next;
  act(() => {
    for (const listener of [...listenersOf("change")]) {
      listener();
    }
  });
}

beforeEach(() => {
  matches = false;
  listenersByType.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({
      addEventListener: (type: string, listener: Listener) => {
        listenersOf(type).add(listener);
      },
      get matches() {
        return matches;
      },
      removeEventListener: (type: string, listener: Listener) => {
        listenersOf(type).delete(listener);
      },
    }),
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: originalMatchMedia,
    writable: true,
  });
});

describe("useMediaQuery escuta o evento change da consulta", () => {
  it("segue a janela quando o navegador avisa com `change`", () => {
    const { result } = renderHook(() => useMediaQuery(QUERY));
    expect(result.current).toBe(false);

    resizeWindow(true);
    expect(result.current).toBe(true);

    resizeWindow(false);
    expect(result.current).toBe(false);
  });

  it("ao sair da tela solta o ouvinte de `change` que pôs", () => {
    const { unmount } = renderHook(() => useMediaQuery(QUERY));
    expect(listenersOf("change").size).toBe(1);

    unmount();

    expect(listenersOf("change").size).toBe(0);
  });
});
