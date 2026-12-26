// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCESS_RENEW_FAILED,
  ACCESS_RENEWED,
  ACCESS_RENEWING,
  ACCESS_RETRY,
  OfflineAccessGate,
  useOfflineAccessExpired,
} from "./offline-access-expired";
import type { OfflineRuntime, RuntimeSnapshot } from "./offline-runtime";
import { RuntimeContext } from "./runtime-context";

const baseSnapshot: RuntimeSnapshot = {
  bootstrapped: true,
  counts: { pending: 0, rejected: 0, sending: 0 },
  dataVersion: 0,
  expiredWhileOpen: false,
  lastSyncAt: null,
  leaseExpiresAt: "2026-10-17T12:00:00.000Z",
  legalAcceptanceRequired: false,
  online: true,
  organizationClosed: false,
  phase: "expired",
  reason: "offline_access_expired",
  renewalRefused: false,
  sessionRefused: false,
  syncing: false,
};

function fakeRuntime(initial: Partial<RuntimeSnapshot>) {
  let current = { ...baseSnapshot, ...initial };
  const listeners = new Set<() => void>();
  const syncNow = vi.fn(() => Promise.resolve());
  const runtime = {
    getSnapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    syncNow,
  } as unknown as OfflineRuntime;
  const set = (next: Partial<RuntimeSnapshot>) => {
    current = { ...current, ...next };
    act(() => {
      for (const listener of listeners) {
        listener();
      }
    });
  };
  return { runtime, set, syncNow };
}

function Expired() {
  return <output>{useOfflineAccessExpired() ? "vencido" : "em dia"}</output>;
}

function mount(initial: Partial<RuntimeSnapshot> = {}) {
  const fake = fakeRuntime(initial);
  render(
    <RuntimeContext.Provider value={fake.runtime}>
      <OfflineAccessGate>
        <p>A página</p>
      </OfflineAccessGate>
    </RuntimeContext.Provider>
  );
  return fake;
}

const retryButton = () => screen.getByRole("button", { name: ACCESS_RETRY });
const statusText = () => screen.getByRole("status").textContent;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o aviso de acesso vencido: Tentar agora", () => {
  it("o toque pede uma sincronização", () => {
    const { syncNow } = mount();

    act(() => retryButton().click());

    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it("quando o botão sai para renovar, o foco fica no aviso", () => {
    const { set } = mount();
    const title = screen.getByRole("heading");
    act(() => retryButton().focus());

    act(() => retryButton().click());
    set({ syncing: true });

    expect(screen.queryByRole("button", { name: ACCESS_RETRY })).toBeNull();
    expect(document.activeElement).toBe(title);
  });
});

describe("o aviso de acesso vencido: a linha da renovação", () => {
  it("é uma região de status que o leitor de tela anuncia quando muda", () => {
    const { set } = mount({ online: false });
    const region = screen.getByRole("status");
    expect(region.textContent).toBe("");
    expect(region.getAttribute("aria-live")).toBe("polite");

    set({ online: true });

    expect(screen.getByRole("status")).toBe(region);
    expect(region.textContent).toBe(ACCESS_RENEW_FAILED);
  });

  it("sem conexão não diz que a conexão voltou, mesmo com uma sincronização ainda correndo", () => {
    mount({ online: false, syncing: true });

    expect(statusText()).not.toContain(ACCESS_RENEWING);
  });
});

describe("Acesso renovado. não sobra depois que a loja muda", () => {
  it("sai da tela quando a loja volta a abrir", () => {
    const { set } = mount();
    set({ phase: "ready", reason: null });
    expect(statusText()).toBe(ACCESS_RENEWED);

    set({ phase: "starting" });

    expect(statusText()).toBe("");
  });

  it("trocar de loja com o acesso vencido não anuncia renovação na outra", () => {
    const { set } = mount();

    set({ phase: "starting", reason: null });
    set({ phase: "ready" });

    expect(statusText()).toBe("");
  });
});

describe("useOfflineAccessExpired", () => {
  it("só diz vencido enquanto o acesso está vencido", () => {
    const { runtime, set } = fakeRuntime({});
    render(
      <RuntimeContext.Provider value={runtime}>
        <Expired />
      </RuntimeContext.Provider>
    );
    expect(statusText()).toBe("vencido");

    set({ phase: "ready" });

    expect(statusText()).toBe("em dia");
  });
});
