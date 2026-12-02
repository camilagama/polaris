// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_PENDING_WORK } from "../pwa/update-model";
import type { UpdateSnapshot, UpdateStore } from "../pwa/update-store";

const state: { store: UpdateStore | null } = { store: null };
vi.mock("../pwa/runtime", () => ({ getUpdateStore: () => state.store }));

const { AppVersionLine } = await import("./app-version-line");

const WITHOUT_BUILD: UpdateSnapshot = {
  current: null,
  pending: null,
  swapping: false,
  work: NO_PENDING_WORK,
};
const WITH_BUILD: UpdateSnapshot = {
  ...WITHOUT_BUILD,
  current: {
    activatedAt: null,
    id: "a1b2c3d4e5f6",
    publishedAt: Date.parse("2026-10-28T13:00:00.000Z"),
    seenAt: null,
    urgent: false,
    workerId: null,
  },
};

function storeOf(first: UpdateSnapshot) {
  let snapshot = first;
  const listeners = new Set<() => void>();
  const store = {
    getSnapshot: () => snapshot,
    refreshWork: () => Promise.resolve(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as UpdateStore;
  return {
    publish(next: UpdateSnapshot) {
      snapshot = next;
      for (const listener of listeners) {
        listener();
      }
    },
    store,
  };
}

const UNKNOWN = "Versão não identificada";
const PUBLISHED_DAY = /^Versão 2026\.10\.28/;

const unseen = () => {
  const words = screen.getByText(UNKNOWN);
  return (
    words.classList.contains("invisible") &&
    words.getAttribute("aria-hidden") === "true"
  );
};

describe("a linha da versão enquanto a página lê a build", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("fica escondida por 3 s e depois diz que a versão não foi identificada", () => {
    state.store = storeOf(WITHOUT_BUILD).store;
    render(<AppVersionLine />);
    expect(document.querySelector("#versao-do-app")).not.toBeNull();
    expect(unseen()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(2999);
    });
    expect(unseen()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(unseen()).toBe(false);
    expect(screen.getByText(UNKNOWN).getAttribute("aria-hidden")).toBeNull();
  });

  it("a versão que chega antes dos 3 s toma o lugar do texto, sem passar por 'não identificada'", () => {
    const { publish, store } = storeOf(WITHOUT_BUILD);
    state.store = store;
    render(<AppVersionLine />);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      publish(WITH_BUILD);
    });
    expect(screen.getByText(PUBLISHED_DAY)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByText(UNKNOWN)).toBeNull();
  });
});
