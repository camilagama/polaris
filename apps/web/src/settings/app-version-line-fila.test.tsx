// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_PENDING_WORK } from "../pwa/update-model";
import type { UpdateSnapshot, UpdateStore } from "../pwa/update-store";

const state: { store: UpdateStore | null } = { store: null };
vi.mock("../pwa/runtime", () => ({ getUpdateStore: () => state.store }));

const { AppVersionLine } = await import("./app-version-line");

const NEW_VERSION = /Nova versão pronta/;
const GOES_IN_BY_ITSELF = /Entra sozinha/;
const WAITS_FOR_ATTENTION = /Entra depois que as pendências forem resolvidas/;

const WITHOUT_WAITING: UpdateSnapshot = {
  current: {
    activatedAt: null,
    id: "a1b2c3d4e5f6",
    publishedAt: Date.parse("2026-10-28T13:00:00.000Z"),
    seenAt: null,
    urgent: false,
    workerId: null,
  },
  pending: null,
  swapping: false,
  work: NO_PENDING_WORK,
};
const PENDING = {
  build: null,
  firstSeenAt: 0,
  kind: "waiting",
  urgent: false,
} as const;
const WAITING: UpdateSnapshot = { ...WITHOUT_WAITING, pending: PENDING };

function storeOf(first: UpdateSnapshot, queue: { rejected: number }) {
  let snapshot = first;
  const listeners = new Set<() => void>();
  const publish = (next: UpdateSnapshot) => {
    snapshot = next;
    for (const listener of listeners) {
      listener();
    }
  };
  const refreshWork = vi.fn(() => {
    if (snapshot.work.rejected !== queue.rejected) {
      publish({
        ...snapshot,
        work: { ...snapshot.work, rejected: queue.rejected },
      });
    }
    return Promise.resolve();
  });
  state.store = {
    getSnapshot: () => snapshot,
    refreshWork,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as UpdateStore;
  return { publish, refreshWork };
}

const link = () => screen.queryByRole("link", { name: "Ver Pendências" });
const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

describe("a linha da versão e a fila do aparelho", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("sem versão nova esperando, um registro recusado não faz a linha falar em versão nova", () => {
    storeOf(
      { ...WITHOUT_WAITING, work: { ...NO_PENDING_WORK, rejected: 1 } },
      { rejected: 1 }
    );
    render(<AppVersionLine />);
    expect(screen.queryByText(NEW_VERSION)).toBeNull();
    expect(link()).toBeNull();
  });

  it("sem versão nova esperando, a fila não é lida", () => {
    const { refreshWork } = storeOf(WITHOUT_WAITING, { rejected: 0 });
    render(<AppVersionLine />);
    pass(60_000);
    expect(refreshWork).not.toHaveBeenCalled();
  });

  it("aberta com uma versão esperando, já diz que um registro recusado segura a troca", () => {
    storeOf(WAITING, { rejected: 1 });
    render(<AppVersionLine />);
    expect(screen.queryByText(WAITS_FOR_ATTENTION)).not.toBeNull();
    expect(link()).not.toBeNull();
    expect(screen.queryByText(GOES_IN_BY_ITSELF)).toBeNull();
  });

  it("a versão que passa a esperar com a tela aberta faz a fila ser lida e a linha mandar a Pendências", () => {
    const { publish } = storeOf(WITHOUT_WAITING, { rejected: 1 });
    render(<AppVersionLine />);
    act(() => publish(WAITING));
    expect(link()).not.toBeNull();
    expect(screen.queryByText(GOES_IN_BY_ITSELF)).toBeNull();
  });

  it("depois de sair da tela, a fila deixa de ser lida", () => {
    const { refreshWork } = storeOf(WAITING, { rejected: 0 });
    const { unmount } = render(<AppVersionLine />);
    pass(15_000);
    expect(refreshWork).toHaveBeenCalledTimes(2);
    unmount();
    pass(60_000);
    expect(refreshWork).toHaveBeenCalledTimes(2);
  });
});
