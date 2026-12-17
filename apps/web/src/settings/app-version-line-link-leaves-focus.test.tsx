// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NO_PENDING_WORK } from "../pwa/update-model";
import type { UpdateSnapshot, UpdateStore } from "../pwa/update-store";

const state: { store: UpdateStore | null } = { store: null };
vi.mock("../pwa/runtime", () => ({ getUpdateStore: () => state.store }));

const { AppVersionLine } = await import("./app-version-line");

const READ_QUEUE_EVERY_MS = 15_000;
const LINK = "Ver Pendências";
const FREED = /Entra sozinha/;

const WAITING_WITH_REFUSED: UpdateSnapshot = {
  current: {
    activatedAt: null,
    id: "a1b2c3d4e5f6",
    publishedAt: Date.parse("2026-10-28T13:00:00.000Z"),
    seenAt: null,
    urgent: false,
    workerId: null,
  },
  pending: { build: null, firstSeenAt: 0, kind: "waiting", urgent: false },
  swapping: false,
  work: { ...NO_PENDING_WORK, rejected: 2 },
};

function storeOf(first: UpdateSnapshot, reads: { rejected: number }) {
  let snapshot = first;
  const listeners = new Set<() => void>();
  const store = {
    getSnapshot: () => snapshot,
    refreshWork: () => {
      if (snapshot.work.rejected !== reads.rejected) {
        snapshot = {
          ...snapshot,
          work: { ...snapshot.work, rejected: reads.rejected },
        };
        for (const listener of listeners) {
          listener();
        }
      }
      return Promise.resolve();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as UpdateStore;
  return store;
}

function mount(reads: { rejected: number }) {
  state.store = storeOf(WAITING_WITH_REFUSED, reads);
  render(
    <>
      <button id="outro" type="button">
        Outro
      </button>
      <main id="conteudo" tabIndex={-1}>
        <AppVersionLine />
      </main>
    </>
  );
}

const reread = () => {
  act(() => {
    vi.advanceTimersByTime(READ_QUEUE_EVERY_MS);
  });
};
const link = () => screen.getByRole("link", { name: LINK });
const content = () => document.getElementById("conteudo");

describe("o link Ver Pendências da linha da versão sai com a tela aberta", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("com o foco no link, a releitura sem recusados troca a frase e leva o foco a #conteudo", () => {
    const reads = { rejected: 2 };
    mount(reads);
    act(() => link().focus());
    expect(document.activeElement).toBe(link());

    reads.rejected = 0;
    reread();

    expect(screen.queryByRole("link", { name: LINK })).toBeNull();
    expect(screen.getByText(FREED)).toBeTruthy();
    expect(document.activeElement).toBe(content());
  });

  it("com o foco em outro controle, o foco não muda", () => {
    const reads = { rejected: 2 };
    mount(reads);
    const other = document.getElementById("outro");
    act(() => other?.focus());

    reads.rejected = 0;
    reread();

    expect(screen.queryByRole("link", { name: LINK })).toBeNull();
    expect(document.activeElement).toBe(other);
  });

  it("sem foco em nada, ninguém ganha foco", () => {
    const reads = { rejected: 2 };
    mount(reads);
    expect(document.activeElement).toBe(document.body);

    reads.rejected = 0;
    reread();

    expect(screen.queryByRole("link", { name: LINK })).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("quem passou do link para outro controle e depois a fila zera fica onde está", () => {
    const reads = { rejected: 2 };
    mount(reads);
    const other = document.getElementById("outro");
    act(() => link().focus());
    act(() => other?.focus());

    reads.rejected = 0;
    reread();

    expect(document.activeElement).toBe(other);
  });

  it("com recusados ainda na releitura, o link fica e o foco fica nele", () => {
    const reads = { rejected: 2 };
    mount(reads);
    act(() => link().focus());

    reads.rejected = 3;
    reread();

    expect(link()).toBeTruthy();
    expect(document.activeElement).toBe(link());
  });

  it("o link continua apontando para Pendências", () => {
    const reads = { rejected: 2 };
    mount(reads);
    expect(link().getAttribute("href")).toBe("/attention");
  });

  it("o clique no link navega como antes: a linha não o cancela", () => {
    const reads = { rejected: 2 };
    mount(reads);
    act(() => link().focus());
    let canceledByTheApp: boolean | null = null;
    document.addEventListener(
      "click",
      (event) => {
        canceledByTheApp = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true }
    );

    fireEvent.click(link());

    expect(canceledByTheApp).toBe(false);
    expect(link().getAttribute("href")).toBe("/attention");
    expect(document.activeElement).toBe(link());
  });
});
