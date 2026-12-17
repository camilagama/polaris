// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCESS_EXPIRED_TITLE,
  ACCESS_RENEWED,
  OfflineAccessGate,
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
  phase: "ready",
  reason: null,
  renewalRefused: false,
  sessionRefused: false,
  syncing: false,
};

function fakeRuntime(initial: RuntimeSnapshot) {
  let current = initial;
  const listeners = new Set<() => void>();
  const runtime = {
    getSnapshot: () => current,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    syncNow: () => Promise.resolve(),
  } as unknown as OfflineRuntime;
  const set = (next: Partial<RuntimeSnapshot>) => {
    current = { ...current, ...next };
    act(() => {
      for (const listener of listeners) {
        listener();
      }
    });
  };
  return { runtime, set };
}

const mounted: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.useRealTimers();
});

function mount(initial: Partial<RuntimeSnapshot>) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { runtime, set } = fakeRuntime({ ...baseSnapshot, ...initial });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <RuntimeContext.Provider value={runtime}>
        <button id="menu" type="button">
          Menu
        </button>
        <main id="conteudo" tabIndex={-1}>
          <OfflineAccessGate>
            <p>A página</p>
          </OfflineAccessGate>
        </main>
      </RuntimeContext.Provider>
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const flush = () => {
    act(() => {
      vi.advanceTimersByTime(0);
    });
  };
  return { flush, host, set };
}

const main = () => document.getElementById("conteudo");

describe("o acesso sem conexão volta sozinho: o foco do aviso vai ao conteúdo", () => {
  it("com o foco no aviso, quando o acesso volta o foco está em #conteudo e Acesso renovado. aparece", () => {
    const { flush, host, set } = mount({ online: false, phase: "expired" });
    const title = host.querySelector("h1, h2, h3");
    expect(title?.textContent).toBe(ACCESS_EXPIRED_TITLE);
    expect(document.activeElement).toBe(title);

    set({ online: true, phase: "ready" });
    flush();

    expect(host.textContent).not.toContain(ACCESS_EXPIRED_TITLE);
    expect(document.activeElement).toBe(main());
    expect(host.querySelector("[role=status]")?.textContent).toBe(
      ACCESS_RENEWED
    );
  });

  it("quem já está em outro controle fica onde está", () => {
    const { flush, set } = mount({ online: false, phase: "expired" });
    const menu = document.getElementById("menu");
    act(() => menu?.focus());
    expect(document.activeElement).toBe(menu);

    set({ online: true, phase: "ready" });
    flush();

    expect(document.activeElement).toBe(menu);
  });

  it("o app aberto já com acesso não toma o foco", () => {
    const { flush, set } = mount({ phase: "ready" });
    flush();
    expect(document.activeElement).toBe(document.body);

    set({ dataVersion: 1 });
    flush();

    expect(document.activeElement).toBe(document.body);
  });

  it("a linha Acesso renovado. não recebe o foco e some no tempo de hoje", () => {
    const { flush, host, set } = mount({ online: false, phase: "expired" });
    set({ online: true, phase: "ready" });
    flush();
    const status = host.querySelector("[role=status]");
    expect(status?.textContent).toBe(ACCESS_RENEWED);
    expect(document.activeElement).not.toBe(status);

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(status?.textContent).toBe("");
  });
});
