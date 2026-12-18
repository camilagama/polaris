// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeState } from "./use-home";

const store = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const box: {
    online: boolean;
    state: unknown;
    version: number;
  } = { online: true, state: null, version: 0 };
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
        reads: { goals: true, inventory: false, report: true },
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
vi.mock("./home-attention", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-attention")>()),
  AttentionBlock: () => null,
  AttentionNotes: () => null,
}));
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { HomePage } = await import("./home-page");

const HIDDEN = { status: "hidden" } as const;

const FIGURES = {
  data: {
    before: { cards: { salesCount: 2 }, daily: [] },
    month: {
      cards: { salesCount: 3 },
      daily: [],
      generatedAt: "2026-10-23T15:00:00.000Z",
      quality: { itemLinesWithUnknownCost: 0, salesCount: 3 },
    },
    today: TODAY,
  },
  status: "ready",
} as const;

function goalOf(id: string, overrides: Partial<GoalReadModel>): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-09-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id,
    kind: "net_sales",
    name: id,
    organizationId: "org-a",
    paused: false,
    progress: {
      percent: "10.00",
      periodEnded: false,
      reached: false,
      value: "500.00",
    },
    settledAt: null,
    startsOn: "2026-10-01",
    status: "active",
    target: "5000.00",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

const ACTIVE = goalOf("meta-a", {});
const ACTIVE_OTHER = goalOf("meta-b", {
  progress: {
    percent: "50.00",
    periodEnded: false,
    reached: false,
    value: "2500.00",
  },
});

function stateOf(overrides: Record<string, unknown>): HomeState {
  return {
    checklist: HIDDEN,
    copyRefused: false,
    figures: FIGURES,
    goals: { data: [], status: "ready" },
    rhythm: HIDDEN,
    sessionRefused: false,
    stock: HIDDEN,
    ...overrides,
  } as unknown as HomeState;
}

const DEFINE = () => screen.getByRole("link", { name: "Definir meta" });
const FOOTER = () =>
  document.querySelector<HTMLElement>('[data-slot="card-frame-link"]');
const NEXT = () => screen.getByRole("button", { name: "Próxima meta" });

const CASES: {
  control: () => HTMLElement | null;
  goals: GoalReadModel[];
  name: string;
}[] = [
  { control: DEFINE, goals: [], name: "loja sem meta, em Definir meta" },
  { control: FOOTER, goals: [ACTIVE], name: "meta ativa, no link do rodapé" },
  {
    control: NEXT,
    goals: [ACTIVE, ACTIVE_OTHER],
    name: "mais de uma meta, na seta",
  },
];

function title(): HTMLElement {
  return screen.getByRole("heading", { level: 1, name: "Início" });
}

function focusOn(element: HTMLElement | null): HTMLElement {
  if (element === null) {
    throw new Error("controle não está na tela");
  }
  element.focus();
  fireEvent.focus(element);
  return element;
}

function go(next: { state: HomeState }) {
  act(() => store.set(next));
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T15:00:00.000Z"),
    toFake: ["Date"],
  });
  store.box.online = true;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function open(item: (typeof CASES)[number]) {
  store.set({
    online: true,
    state: stateOf({ goals: { data: item.goals, status: "ready" } }),
  });
  render(<HomePage />);
}

const TRANSITIONS: {
  after: (item: (typeof CASES)[number]) => HomeState;
  name: string;
}[] = [
  {
    after: (item) =>
      stateOf({
        goals: { data: item.goals, status: "ready" },
        sessionRefused: true,
      }),
    name: "a sessão é recusada",
  },
  {
    after: () => stateOf({ goals: { status: "loading" } }),
    name: "a leitura das metas volta ao esqueleto",
  },
];

describe.each(TRANSITIONS)("Início, Meta: $name", (transition) => {
  describe.each(CASES)("$name", (item) => {
    it("leva o foco ao título Início, sem rolar", () => {
      open(item);
      const control = focusOn(item.control());
      expect(document.activeElement).toBe(control);
      const focus = vi.spyOn(title(), "focus");
      go({ state: transition.after(item) });
      expect(control.isConnected).toBe(false);
      expect(document.activeElement).toBe(title());
      expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
    });

    it("não move o foco de quem estava em outro bloco", () => {
      open(item);
      const other = focusOn(screen.getByRole("link", { name: "Nova venda" }));
      go({ state: transition.after(item) });
      expect(document.activeElement).toBe(other);
    });

    it("não move o foco de quem não estava em nada", () => {
      open(item);
      go({ state: transition.after(item) });
      expect(document.activeElement).toBe(document.body);
    });

    it("não puxa o foco de quem saiu do bloco Meta para outro controle antes da mudança", () => {
      open(item);
      const inside = focusOn(item.control());
      const other = screen.getByRole("link", { name: "Nova venda" });
      other.focus();
      fireEvent.blur(inside);
      fireEvent.focus(other);
      go({ state: transition.after(item) });
      expect(document.activeElement).toBe(other);
    });
  });
});

describe("Início, Meta: Tentar novamente", () => {
  it("leva o foco ao título quando a leitura recomeça", () => {
    store.set({
      online: true,
      state: stateOf({ goals: { retryable: true, status: "error" } }),
    });
    render(<HomePage />);
    const retry = focusOn(
      screen.getByRole("button", { name: "Tentar novamente" })
    );
    const focus = vi.spyOn(title(), "focus");
    go({ state: stateOf({ goals: { status: "loading" } }) });
    expect(retry.isConnected).toBe(false);
    expect(document.activeElement).toBe(title());
    // Only proves the focus went to the title; not duplicating it is the hook's guarantee.
    expect(focus).toHaveBeenCalledOnce();

    act(() => title().blur());
    expect(document.activeElement).toBe(document.body);
    go({
      state: stateOf({ goals: { retryable: true, status: "error" } }),
    });
    go({ state: stateOf({ goals: { status: "loading" } }) });
    expect(document.activeElement).toBe(document.body);
    expect(focus).toHaveBeenCalledOnce();
  });
});
