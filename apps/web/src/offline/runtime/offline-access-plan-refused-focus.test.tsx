// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCESS_EXPIRED_TITLE,
  ACCESS_RENEWED,
  OfflineAccessGate,
} from "./offline-access-expired";
import {
  type OfflineRuntime,
  PLAN_REFUSED_REASON,
  type RuntimeSnapshot,
} from "./offline-runtime";
import { RuntimeContext } from "./runtime-context";

const expired: RuntimeSnapshot = {
  bootstrapped: false,
  counts: { pending: 1, rejected: 0, sending: 0 },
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
  syncing: true,
};

/** What the runtime publishes when the renewal is refused because of the plan. */
const refusedByPlan: Partial<RuntimeSnapshot> = {
  leaseExpiresAt: null,
  phase: "unavailable",
  reason: PLAN_REFUSED_REASON,
  syncing: false,
};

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

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  let current = expired;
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
    act(() => {
      vi.advanceTimersByTime(0);
    });
  };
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
  return { host, set };
}

const main = () => document.getElementById("conteudo");

describe("the plan refusal takes the expired notice away", () => {
  it("the page comes back with the focus on the content, and no 'Acesso renovado.'", () => {
    const { host, set } = mount();
    const title = host.querySelector("h1, h2, h3");
    expect(title?.textContent).toBe(ACCESS_EXPIRED_TITLE);
    expect(document.activeElement).toBe(title);

    set(refusedByPlan);

    expect(host.textContent).toContain("A página");
    expect(host.textContent).not.toContain(ACCESS_EXPIRED_TITLE);
    expect(host.textContent).not.toContain(ACCESS_RENEWED);
    expect(document.activeElement).toBe(main());
  });

  it("whoever is already on another control stays there", () => {
    const { set } = mount();
    const menu = document.getElementById("menu");
    act(() => menu?.focus());

    set(refusedByPlan);

    expect(document.activeElement).toBe(menu);
  });

  it("a later ready, with no expired access before it, announces nothing", () => {
    const { host, set } = mount();
    set(refusedByPlan);

    set({ phase: "ready", reason: null });

    expect(host.textContent).not.toContain(ACCESS_RENEWED);
  });
});
