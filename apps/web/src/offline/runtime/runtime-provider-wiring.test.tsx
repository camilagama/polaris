// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  tryConnectionNow,
  useConnectionOnline,
} from "../../lib/browser-connection";
import {
  announceLegalAcceptance,
  markLegalAcceptanceRequired,
} from "../../lib/legal-acceptance";
import type { RuntimeDependencies } from "./offline-runtime";
import { useOfflineRuntime } from "./runtime-context";
import {
  IdleRuntimeProvider,
  OfflineRuntimeProvider,
} from "./runtime-provider";

interface FakeSnapshot {
  counts: { pending: number; rejected: number; sending: number };
  phase: string;
  reason: string | null;
  sessionRefused: boolean;
}

const world = vi.hoisted(() => {
  const createRuntime = () => {
    const listeners = new Set<() => void>();
    let snapshot: FakeSnapshot = {
      counts: { pending: 0, rejected: 0, sending: 0 },
      phase: "off",
      reason: null,
      sessionRefused: false,
    };
    const set = (next: Partial<FakeSnapshot>) => {
      snapshot = { ...snapshot, ...next };
      for (const listener of listeners) {
        listener();
      }
    };
    return {
      connectionChanged: vi.fn(),
      getSnapshot: () => snapshot,
      pageReturned: vi.fn(),
      retriesQuietly: () => false,
      set,
      // como o de verdade: abrir uma loja fecha antes a que estava aberta
      start: vi.fn((_organizationId: string) => {
        set({ phase: "off" });
        set({ phase: "ready" });
        return Promise.resolve();
      }),
      stop: vi.fn(() => {
        set({ phase: "off" });
        return Promise.resolve();
      }),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      syncNow: vi.fn(() => Promise.resolve()),
      workSource: () => ({}),
    };
  };
  return {
    createRuntime,
    dependencies: [] as unknown[],
    load: { current: { id: "org-a" }, status: "ready" } as {
      current?: { id: string };
      status: string;
    },
    /** What the next runtime's `start` does, when not the default "opens at once". */
    nextStart: null as null | (() => Promise<void>),
    reload: vi.fn(),
    runtimes: [] as ReturnType<typeof createRuntime>[],
    sessionOver: false,
  };
});

vi.mock("./enabled", () => ({ OFFLINE_RUNTIME_ENABLED: true }));
vi.mock("./offline-runtime", () => ({
  OfflineRuntime: vi.fn(function FakeRuntime(dependencies: unknown) {
    const runtime = world.createRuntime();
    if (world.nextStart) {
      runtime.start.mockImplementation(world.nextStart);
      world.nextStart = null;
    }
    world.dependencies.push(dependencies);
    world.runtimes.push(runtime);
    return runtime;
  }),
}));
vi.mock("./runtime-api", () => ({ createRpcRuntimeApi: () => ({}) }));
vi.mock("./data-channel", () => ({ openBrowserDataChannel: () => ({}) }));
vi.mock("./runtime-stores", () => ({ openRuntimeStores: () => ({}) }));
vi.mock("./session-ended", () => ({
  isSessionOver: () => world.sessionOver,
}));
vi.mock("../logout-purge", () => ({
  purgeNamespace: () => undefined,
  wipeNamespaceCollections: () => undefined,
}));
vi.mock("../outbox/outbox-on-disk", () => ({ anyOutboxOnDisk: () => false }));
vi.mock("../namespace", () => ({ localNamespace: () => "ns" }));
vi.mock("../../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../../pwa/runtime", () => ({ getUpdateStore: () => null }));
vi.mock("../../lib/current-organization", () => ({
  useOrganizationLoad: () => ({ load: world.load, reload: world.reload }),
}));

/** The Web Locks of one browser: one holder per name, the others wait in line. */
function fakeLocks() {
  const held = new Set<string>();
  const waiting = new Map<string, (() => void)[]>();
  const run = async (name: string, task: () => unknown) => {
    held.add(name);
    try {
      return await task();
    } finally {
      held.delete(name);
      waiting.get(name)?.shift()?.();
    }
  };
  return {
    request: (
      name: string,
      options: { ifAvailable?: boolean; signal?: AbortSignal },
      callback: (lock: object | null) => unknown
    ): Promise<unknown> => {
      if (!held.has(name)) {
        return run(name, () => callback({}));
      }
      if (options.ifAvailable) {
        return Promise.resolve(callback(null));
      }
      return new Promise((resolve, reject) => {
        const line = waiting.get(name) ?? [];
        const grant = () => resolve(run(name, () => callback({})));
        waiting.set(name, [...line, grant]);
        options.signal?.addEventListener("abort", () => {
          const current = waiting.get(name) ?? [];
          waiting.set(
            name,
            current.filter((entry) => entry !== grant)
          );
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    },
  };
}

const MINUTE = 60_000;

let networkUp = true;

async function pass(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function setNetwork(up: boolean) {
  networkUp = up;
  act(() => {
    window.dispatchEvent(new Event(up ? "online" : "offline"));
  });
  await pass(5000);
}

function ConnectionLine() {
  return <output>{useConnectionOnline() ? "online" : "sem conexão"}</output>;
}

async function mount() {
  const view = render(
    <OfflineRuntimeProvider>
      <ConnectionLine />
    </OfflineRuntimeProvider>
  );
  await pass(0);
  const runtime = world.runtimes.at(-1);
  if (!runtime) {
    throw new Error("no runtime");
  }
  return {
    rerender: async () => {
      view.rerender(
        <OfflineRuntimeProvider>
          <ConnectionLine />
        </OfflineRuntimeProvider>
      );
      await pass(0);
    },
    runtime,
    unmount: async () => {
      view.unmount();
      await pass(0);
    },
  };
}

type Tab = Awaited<ReturnType<typeof mount>>;

/** How many times each tab syncs during the next minute. */
async function syncsInAMinute(...tabs: Tab[]) {
  for (const tab of tabs) {
    tab.runtime.syncNow.mockClear();
  }
  await pass(MINUTE);
  return tabs.map((tab) => tab.runtime.syncNow.mock.calls.length);
}

beforeEach(() => {
  vi.useFakeTimers();
  world.dependencies.length = 0;
  world.runtimes.length = 0;
  world.load = { current: { id: "org-a" }, status: "ready" };
  world.nextStart = null;
  world.sessionOver = false;
  world.reload.mockClear();
  networkUp = true;
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: fakeLocks(),
  });
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => networkUp,
  });
  vi.stubGlobal("fetch", () =>
    networkUp
      ? Promise.resolve(
          new Response(JSON.stringify({ status: "ok" }), {
            headers: {
              "content-type": "application/json",
              "x-request-id": "0199c2d0-0000-7000-8000-000000000001",
            },
          })
        )
      : Promise.reject(new TypeError("Failed to fetch"))
  );
});

afterEach(async () => {
  // com o provedor ainda montado, que é quem ouve a volta da rede
  await setNetwork(true);
  cleanup();
  announceLegalAcceptance();
  Reflect.deleteProperty(navigator, "locks");
  Reflect.deleteProperty(navigator, "onLine");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a sincronização de cada minuto", () => {
  it("roda na aba aberta", async () => {
    const tab = await mount();

    expect(await syncsInAMinute(tab)).toEqual([1]);
  });

  it("roda com o acesso vencido: é ela que o renova", async () => {
    const tab = await mount();
    act(() => tab.runtime.set({ phase: "expired" }));

    expect(await syncsInAMinute(tab)).toEqual([1]);
  });

  it("com a mesma loja em duas abas, só uma puxa", async () => {
    const first = await mount();
    const second = await mount();

    expect(await syncsInAMinute(first, second)).toEqual([1, 0]);
  });

  it("lojas diferentes em duas abas puxam cada uma a sua", async () => {
    const first = await mount();
    world.load = { current: { id: "org-b" }, status: "ready" };
    const second = await mount();

    expect(await syncsInAMinute(first, second)).toEqual([1, 1]);
  });

  it("uma aba em que a loja fica indisponível deixa a outra puxar", async () => {
    const stuck = await mount();
    act(() => stuck.runtime.set({ phase: "unavailable" }));
    const second = await mount();

    expect(await syncsInAMinute(second)).toEqual([1]);
  });

  it("quando a aba que puxava fecha a loja, a outra assume", async () => {
    const first = await mount();
    const second = await mount();

    await first.unmount();

    expect(await syncsInAMinute(second)).toEqual([1]);
  });
});

describe("a vez de puxar depois de trocar de loja", () => {
  it("a aba que saiu da loja não fica com a vez dela", async () => {
    const moved = await mount();
    world.load = { current: { id: "org-b" }, status: "ready" };
    await moved.rerender();

    world.load = { current: { id: "org-a" }, status: "ready" };
    const newcomer = await mount();

    expect(await syncsInAMinute(newcomer)).toEqual([1]);
  });
});

describe("Tentar agora", () => {
  it("sincroniza a loja aberta", async () => {
    const { runtime } = await mount();
    runtime.syncNow.mockClear();

    await act(() => tryConnectionNow());

    expect(runtime.syncNow).toHaveBeenCalledTimes(1);
  });
});

describe("sair da loja", () => {
  it("antes de ela terminar de abrir não deixa sincronização para trás", async () => {
    let opened: () => void = () => undefined;
    world.nextStart = () =>
      new Promise<void>((resolve) => {
        opened = resolve;
      });
    const tab = await mount();
    await tab.unmount();

    act(() => opened());
    await pass(MINUTE * 2);

    expect(tab.runtime.syncNow).not.toHaveBeenCalled();
  });

  it("quando a sessão acaba o runtime para", async () => {
    const tab = await mount();
    expect(tab.runtime.stop).not.toHaveBeenCalled();

    world.load = { status: "session_ended" };
    await tab.rerender();

    expect(tab.runtime.stop).toHaveBeenCalledTimes(1);
  });

  it("trocar de loja abre a outra", async () => {
    const tab = await mount();

    world.load = { current: { id: "org-b" }, status: "ready" };
    await tab.rerender();

    expect(tab.runtime.start).toHaveBeenLastCalledWith("org-b");
  });
});

describe("a conexão que o runtime enxerga", () => {
  it("a tela sabe quando o navegador perde a rede", async () => {
    await mount();
    expect(screen.getByRole("status").textContent).toBe("online");

    await setNetwork(false);

    expect(screen.getByRole("status").textContent).toBe("sem conexão");
  });

  it("o runtime sabe quando o navegador perde a rede", async () => {
    await mount();
    const dependencies = world.dependencies[0] as RuntimeDependencies;
    expect(dependencies.isOnline()).toBe(true);

    await setNetwork(false);

    expect(dependencies.isOnline()).toBe(false);
  });

  // sem este "não", Sair com a fila só de recusadas não envia nada, não percebe a falta de rede e culpa a recusa
  it("sem rede, o Sair não tenta enviar a fila", async () => {
    await mount();
    const dependencies = world.dependencies[0] as RuntimeDependencies;
    expect(dependencies.mayTry?.()).toBe(true);

    // sem o evento `offline`: a tentativa segue o navegador, não o estado da conexão, que não a pode segurar
    networkUp = false;

    expect(dependencies.mayTry?.()).toBe(false);
  });

  it("o aparelho é registrado sem nome tirado do navegador", async () => {
    await mount();

    const dependencies = world.dependencies[0] as RuntimeDependencies;
    expect(dependencies.deviceLabel).toBeNull();
  });
});

describe("sessão recusada pelo servidor", () => {
  it("relê as lojas uma vez por recusa", async () => {
    const { runtime } = await mount();

    act(() => runtime.set({ sessionRefused: true }));
    act(() => runtime.set({ sessionRefused: true }));
    expect(world.reload).toHaveBeenCalledTimes(1);

    act(() => runtime.set({ sessionRefused: false }));
    act(() => runtime.set({ sessionRefused: true }));
    expect(world.reload).toHaveBeenCalledTimes(2);
  });

  it("não relê quando a tela já sabe que a sessão acabou", async () => {
    const { runtime } = await mount();
    world.sessionOver = true;

    act(() => runtime.set({ sessionRefused: true }));

    expect(world.reload).not.toHaveBeenCalled();
  });
});

describe("o aceite dos termos registrado", () => {
  async function accept() {
    act(() => announceLegalAcceptance());
    await pass(0);
  }

  it("com a loja aberta, envia a fila sem abrir a loja de novo", async () => {
    const { runtime } = await mount();
    act(() => markLegalAcceptanceRequired());
    runtime.start.mockClear();
    runtime.syncNow.mockClear();

    await accept();

    expect(runtime.syncNow).toHaveBeenCalledTimes(1);
    expect(runtime.start).not.toHaveBeenCalled();
    expect(world.reload).not.toHaveBeenCalled();
  });

  it("com a loja que não abriu, abre e envia a fila", async () => {
    const { runtime } = await mount();
    act(() => markLegalAcceptanceRequired());
    act(() => runtime.set({ phase: "unavailable" }));
    runtime.start.mockClear();
    runtime.syncNow.mockClear();

    await accept();

    expect(runtime.start).toHaveBeenCalledWith("org-a");
    expect(runtime.syncNow).toHaveBeenCalledTimes(1);
  });

  it("com as lojas recusadas por falta dele, relê as lojas", async () => {
    world.load = { status: "legal_acceptance_required" };
    await mount();
    act(() => markLegalAcceptanceRequired());

    await accept();

    expect(world.reload).toHaveBeenCalledTimes(1);
  });
});

describe("a tela fora da loja", () => {
  function RuntimeForSair() {
    const runtime = useOfflineRuntime();
    return <output>{runtime ? "lê a fila" : "sem fila"}</output>;
  }

  it("dá ao Sair a fila deste aparelho sem abrir nenhuma loja", async () => {
    render(
      <IdleRuntimeProvider>
        <RuntimeForSair />
      </IdleRuntimeProvider>
    );
    await pass(MINUTE);

    expect(screen.getByRole("status").textContent).toBe("lê a fila");
    expect(world.runtimes[0]?.start).not.toHaveBeenCalled();
  });
});
