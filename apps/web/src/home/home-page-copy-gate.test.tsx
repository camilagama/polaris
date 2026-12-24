// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeState } from "./use-home";

const store = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const box: {
    leaseOrganization: string;
    online: boolean;
    sessionOver: boolean;
    state: unknown;
    version: number;
  } = {
    leaseOrganization: "org-a",
    online: true,
    sessionOver: false,
    state: null,
    version: 0,
  };
  return {
    box,
    set(next: Partial<typeof box>) {
      Object.assign(box, next, { version: box.version + 1 });
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => box.version,
  };
});

const TODAY = "2026-10-23";

vi.mock("./use-home", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const original = await importOriginal<typeof import("./use-home")>();
  const nothing = () => undefined;
  return {
    ...original,
    useHome: () => {
      useSyncExternalStore(store.subscribe, store.version);
      return {
        online: store.box.online,
        reads: { goals: false, inventory: false, report: true },
        reload: nothing,
        reloading: false,
        retryFigures: nothing,
        retryGoals: nothing,
        retryRhythm: nothing,
        serverNow: () => Date.UTC(2026, 9, 23, 15),
        state: store.box.state as HomeState,
      };
    },
  };
});

vi.mock("../offline/runtime/enabled", () => ({
  OFFLINE_RUNTIME_ENABLED: true,
}));
vi.mock("../offline/runtime/runtime-context", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../offline/runtime/runtime-context")
  >()),
  useOfflineRuntime: () => ({
    context: () => ({ organizationId: store.box.leaseOrganization }),
  }),
  useRuntimeSnapshot: () => ({
    counts: { rejected: 0 },
    phase: "ready",
    sessionRefused: false,
  }),
}));
vi.mock("../offline/runtime/session-ended", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../offline/runtime/session-ended")
  >()),
  useSessionOver: () => store.box.sessionOver,
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

vi.mock("./home-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-copy")>()),
  offlineHome: (...args: unknown[]) => ({
    figures:
      args[4] === true
        ? {
            ...FIGURES.data,
            confirmedAt: "2026-10-23T14:00:00.000Z",
            stale: false,
            todayShown: true,
          }
        : null,
    goal: { kind: "online-only" },
    rhythm: null,
  }),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
    organizations: [{ id: "org-a" }],
  }),
}));
vi.mock("./use-home-period", () => ({
  useHomePeriod: () => ({
    chosen: false,
    period: { from: "2026-10-01", to: TODAY },
    refresh: () => undefined,
    source: null,
    state: { isLoading: false },
    today: TODAY,
  }),
}));
vi.mock("./use-first-steps-memory", () => ({
  useFirstStepsMemory: () => "sold",
}));
vi.mock("./closed-store-line", () => ({
  ClosedStoreLine: () => null,
  ReopenedNotice: () => null,
}));
vi.mock("./home-kpi-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-kpi-cards")>()),
  KpiCards: () => <p>Cartões</p>,
}));
vi.mock("./home-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-chart")>()),
  ChartBlock: () => <p>Gráfico</p>,
}));
vi.mock("./home-figures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-figures")>()),
  TopProductsBlock: () => <p>Mais vendidos</p>,
}));
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { HomePage } = await import("./home-page");

const HIDDEN = { status: "hidden" } as const;
const LOADING = { status: "loading" } as const;
const NUMBERS_ERROR = "Não foi possível carregar os números da loja.";
const STALE_TITLE = "Não deu para atualizar";

const FIGURES = {
  data: {
    before: { cards: { salesCount: 2 }, daily: [] },
    month: {
      cards: { salesCount: 3 },
      daily: [],
      generatedAt: "2026-10-23T15:00:00.000Z",
      quality: { itemLinesWithUnknownCost: 0, salesCount: 3 },
      topProducts: [],
    },
    today: TODAY,
  },
  status: "ready",
} as const;

function stateOf(overrides: Record<string, unknown> = {}): HomeState {
  return {
    checklist: HIDDEN,
    copyRefused: false,
    figures: FIGURES,
    goals: HIDDEN,
    rhythm: HIDDEN,
    sessionRefused: false,
    stock: HIDDEN,
    ...overrides,
  } as unknown as HomeState;
}

function go(next: Parameters<typeof store.set>[0]) {
  act(() => store.set(next));
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T15:00:00.000Z"),
    toFake: ["Date"],
  });
  store.set({
    leaseOrganization: "org-a",
    online: true,
    sessionOver: false,
    state: stateOf(),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Início sem conexão, quem pode ver a cópia do aparelho", () => {
  it("mostra a cópia com a sessão em curso e a licença desta loja", () => {
    store.set({ online: false });
    render(<HomePage />);
    expect(screen.getByText("Cartões")).toBeTruthy();
  });

  it("não mostra os números depois que a sessão acabou", () => {
    store.set({ online: false, sessionOver: true });
    render(<HomePage />);
    expect(screen.queryByText("Cartões")).toBeNull();
  });

  it("não mostra os números com a licença em vigor de outra loja", () => {
    store.set({ leaseOrganization: "org-b", online: false });
    render(<HomePage />);
    expect(screen.queryByText("Cartões")).toBeNull();
  });
});

describe("Início, a conexão volta", () => {
  it("com a cópia na tela, ela fica até os números novos chegarem", () => {
    store.set({ online: false });
    render(<HomePage />);
    go({ online: true, state: stateOf({ figures: LOADING }) });
    expect(screen.getByText("Cartões")).toBeTruthy();
    expect(screen.queryByText("Carregando os números…")).toBeNull();
    const underTitle = () => document.getElementById("home-updated");
    expect(underTitle()?.textContent).toContain("Confirmado");
    go({ state: stateOf() });
    expect(screen.getByText("Cartões")).toBeTruthy();
    expect(underTitle()?.textContent).not.toContain("Confirmado");
  });

  it("sem cópia, o sem conexão sai e entra o esqueleto da leitura", () => {
    store.set({ online: false, sessionOver: true });
    render(<HomePage />);
    go({ online: true, state: stateOf({ figures: LOADING }) });
    expect(screen.getByText("Carregando os números…")).toBeTruthy();
  });
});

describe("Início, a leitura dos números falhou", () => {
  it("falha que pode passar: a cópia entra com o aviso", () => {
    store.set({
      state: stateOf({ figures: { retryable: true, status: "error" } }),
    });
    render(<HomePage />);
    expect(screen.getByText(STALE_TITLE)).toBeTruthy();
    expect(screen.getByText("Cartões")).toBeTruthy();
  });

  it("recusa do servidor: o erro fica na tela e a cópia não entra no lugar", () => {
    store.set({
      state: stateOf({ figures: { retryable: false, status: "error" } }),
    });
    render(<HomePage />);
    expect(screen.getByText(NUMBERS_ERROR)).toBeTruthy();
    expect(screen.queryByText(STALE_TITLE)).toBeNull();
    expect(screen.queryByText("Cartões")).toBeNull();
  });
});
