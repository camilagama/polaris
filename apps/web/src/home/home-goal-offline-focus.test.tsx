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
import type { OfflineGoal } from "./home-model";
import type { HomeState } from "./use-home";

const store = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const box: {
    copyGoal: unknown;
    online: boolean;
    state: unknown;
    version: number;
  } = { copyGoal: null, online: true, state: null, version: 0 };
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

vi.mock("./home-copy", async (importOriginal) => {
  const original = await importOriginal<typeof import("./home-copy")>();
  return {
    ...original,
    offlineHome: () => ({
      figures: {
        ...FIGURES.data,
        confirmedAt: "2026-10-23T14:00:00.000Z",
        stale: false,
        todayShown: true,
      },
      goal: store.box.copyGoal,
      rhythm: null,
    }),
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
const LAST_MONTH = goalOf("meta-set", {
  achievedValue: "4000.00",
  endsOn: "2026-09-30",
  progress: null,
  settledAt: "2026-10-20T12:00:00.000Z",
  startsOn: "2026-09-01",
  status: "missed",
});
const ENDED = goalOf("meta-fim", {
  achievedValue: "5200.00",
  endsOn: "2026-10-20",
  progress: null,
  settledAt: "2026-10-21T12:00:00.000Z",
  status: "completed",
});

const ONLINE_ONLY: OfflineGoal = { kind: "online-only" };

function stateOf(goals: GoalReadModel[]): HomeState {
  return {
    checklist: HIDDEN,
    copyRefused: false,
    figures: FIGURES,
    goals: { data: goals, status: "ready" },
    rhythm: HIDDEN,
    sessionRefused: false,
    stock: HIDDEN,
  } as unknown as HomeState;
}

const DEFINE = () => screen.getByRole("link", { name: "Definir meta" });
const FOOTER = () =>
  document.querySelector<HTMLElement>('[data-slot="card-frame-link"]');
const NEXT = () => screen.getByRole("button", { name: "Próxima meta" });

const CASES: {
  copy: OfflineGoal;
  control: () => HTMLElement | null;
  goals: GoalReadModel[];
  name: string;
}[] = [
  {
    control: DEFINE,
    copy: ONLINE_ONLY,
    goals: [],
    name: "loja sem meta, em Definir meta",
  },
  {
    control: DEFINE,
    copy: { currentMonth: "Outubro", goal: LAST_MONTH, kind: "settled" },
    goals: [LAST_MONTH],
    name: "meta do mês passado, em Definir meta",
  },
  {
    control: DEFINE,
    copy: { goal: ENDED, kind: "settled" },
    goals: [ENDED],
    name: "meta encerrada, em Definir meta",
  },
  {
    control: FOOTER,
    copy: { ended: false, goal: ACTIVE, kind: "active" },
    goals: [ACTIVE],
    name: "meta ativa, no link do rodapé",
  },
  {
    control: NEXT,
    copy: { ended: false, goal: ACTIVE, kind: "active" },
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

function go(next: { online: boolean }) {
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
  store.set({ copyGoal: item.copy, online: true, state: stateOf(item.goals) });
  render(<HomePage />);
}

describe.each(CASES)("Início, Meta sem conexão: $name", (item) => {
  it("leva o foco ao título Início, sem rolar, quando a conexão cai", () => {
    open(item);
    const control = focusOn(item.control());
    expect(document.activeElement).toBe(control);
    const focus = vi.spyOn(title(), "focus");
    go({ online: false });
    expect(control.isConnected).toBe(false);
    expect(document.activeElement).toBe(title());
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it("deixa o foco onde está quando a conexão volta", () => {
    open(item);
    focusOn(item.control());
    go({ online: false });
    expect(document.activeElement).toBe(title());
    go({ online: true });
    expect(document.activeElement).toBe(title());
  });

  it("não move o foco de quem estava em outro bloco", () => {
    open(item);
    const other = focusOn(screen.getByRole("link", { name: "Nova venda" }));
    go({ online: false });
    expect(document.activeElement).toBe(other);
  });

  it("não move o foco de quem não estava em nada", () => {
    open(item);
    go({ online: false });
    expect(document.activeElement).toBe(document.body);
  });

  it("não puxa o foco de quem saiu do bloco Meta para outro controle antes da queda", () => {
    open(item);
    const inside = focusOn(item.control());
    const other = screen.getByRole("link", { name: "Nova venda" });
    other.focus();
    fireEvent.blur(inside);
    fireEvent.focus(other);
    go({ online: false });
    expect(document.activeElement).toBe(other);
  });
});
