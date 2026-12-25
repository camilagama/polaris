// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAddress } from "../app-shell/address";
import { InventoryPage } from "../inventory/inventory-page";
import {
  initialStockListState,
  stockLoaded,
} from "../inventory/stock-list-model";
import { StaticOrganizationProvider } from "../lib/current-organization";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { DashboardPage } from "./dashboard-page";
import type { PeriodSummaryState } from "./use-period-summary";

const NOW = new Date("2026-10-25T15:00:00.000Z");
const SENTENCE = "Custo informado agora vale só para as próximas vendas.";
const LINK = { name: "Ver estoque sem custo" };
const MISSING = { name: "Ver o que falta" };
const REMOVE_FILTER = { name: "Tirar o filtro Custo desconhecido" };

const h = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  online: true,
  state: null as unknown,
}));

function useHarness<T>(value: () => T): T {
  return useSyncExternalStore((listener) => {
    h.listeners.add(listener);
    return () => h.listeners.delete(listener);
  }, value);
}

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => useHarness(() => h.online),
}));
vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/runtime-context", () => ({
  useRuntimeSnapshot: () => null,
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./use-goals", () => ({
  useGoals: () => ({
    reload: () => undefined,
    state: { error: null, goals: [], isLoading: true },
  }),
}));
vi.mock("./use-period-summary", () => ({
  useComparisonReads: () => ({ comparison: null, salesComparison: null }),
  usePeriodSummary: () => ({
    refresh: () => undefined,
    state: useHarness(() => h.state),
  }),
}));
vi.mock("../inventory/use-stock-attention", () => ({
  useStockAttention: () => ({ links: [], unavailable: false }),
}));
vi.mock("../inventory/use-stock-entry-link", () => ({
  useStockEntryLink: () => ({ status: "none" }),
}));
vi.mock("../inventory/use-stock-list", () => ({
  useStockList: (
    _organizationId: string,
    _local: unknown,
    initialFilters: Record<string, unknown>
  ) => ({
    applyBalance: () => undefined,
    filters: {
      includeArchived: false,
      query: "",
      stock: "all",
      unknownCost: false,
      ...initialFilters,
    },
    listKey: "k",
    loadMore: () => undefined,
    reload: () => undefined,
    setFilters: () => undefined,
    state: stockLoaded(
      initialStockListState(),
      { entries: [], nextCursor: null },
      "k",
      null
    ),
  }),
}));

type Missing = StoredPeriodSummary["quality"]["missing"];

function summary(missing: Missing): StoredPeriodSummary {
  const lines = missing.includes("unknown_cost") ? 3 : 0;
  const fees = missing.includes("unknown_processing_fee") ? 2 : 0;
  return {
    cards: {
      items: 5,
      marginPercent: "40.00",
      netSales: "250.00",
      operatingResult: "100.00",
      salesCount: 5,
      ticket: "50.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "150.00",
      commercialSurcharges: "0.00",
      contributionMargin: "100.00",
      discounts: "0.00",
      estimatedOperatingResult: "100.00",
      grossProfit: "100.00",
      grossSales: "250.00",
      linkedExpenses: "0.00",
      netSales: "250.00",
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: [],
    generatedAt: NOW.toISOString(),
    period: { from: "2026-10-01", to: "2026-10-31" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 5,
      itemLinesWithUnknownCost: lines,
      level: missing.length > 0 ? "partial" : "complete",
      linkedExpenses: 0,
      missing,
      operatingExpenses: 0,
      processingFeesUnknown: fees,
      salesCount: 5,
    },
  };
}

function read(over: Partial<PeriodSummaryState> = {}): PeriodSummaryState {
  return {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: summary(["unknown_cost"]),
    ...over,
  };
}

function change(next: () => void) {
  act(() => {
    next();
    for (const listener of h.listeners) {
      listener();
    }
  });
}

function Screens() {
  const { pathname } = useAddress();
  return pathname === "/inventory" ? <InventoryPage /> : <DashboardPage />;
}

function show(state: PeriodSummaryState = read()) {
  h.state = state;
  return render(
    <StaticOrganizationProvider
      organization={{
        id: "0199c2d0-0000-7000-8000-00000000a001",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <Screens />
    </StaticOrganizationProvider>
  );
}

async function openPanel() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", MISSING));
  return user;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.listeners.clear();
  h.online = true;
  window.history.replaceState(null, "", "/dashboard");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o caminho para o Estoque no aviso de item sem custo do Resultado", () => {
  it("com custo de item faltando, o painel aberto traz a frase nova depois da de hoje e o link", async () => {
    show();
    await openPanel();
    const today = screen.getByText(
      "O que não é conhecido fica de fora das contas, nunca entra como zero."
    );
    const sentence = screen.getByText(SENTENCE);
    const link = screen.getByRole("link", LINK);
    expect(today.nextElementSibling).toBe(sentence);
    expect(sentence.nextElementSibling).toBe(link);
    expect(link.getAttribute("href")).toBe("/inventory?filtro=sem-custo");
  });

  it("o link abre o Estoque com o filtro Custo desconhecido ligado, sem recarregar a página", async () => {
    show();
    const user = await openPanel();
    const steps = window.history.length;
    let prevented = false;
    const spy = (event: Event) => {
      prevented = event.defaultPrevented;
    };
    window.addEventListener("click", spy);
    await user.click(screen.getByRole("link", LINK));
    window.removeEventListener("click", spy);
    expect(prevented).toBe(true);
    expect(window.history.length).toBe(steps + 1);
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      "/inventory?filtro=sem-custo"
    );
    expect(screen.getByRole("button", REMOVE_FILTER)).toBeTruthy();
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["botão do meio", { button: 1 }],
  ])("com %s o clique é do navegador", async (_name, init) => {
    show();
    await openPanel();
    const push = vi.spyOn(window.history, "pushState");
    let preventedByApp: boolean | null = null;
    // happy-dom follows the address by itself: record what the app did, then hold the default
    const hold = (event: Event) => {
      preventedByApp = event.defaultPrevented;
      event.preventDefault();
    };
    window.addEventListener("click", hold);
    act(() => {
      screen
        .getByRole("link", LINK)
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true, ...init })
        );
    });
    window.removeEventListener("click", hold);
    expect(preventedByApp).toBe(false);
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it.each<[string, Missing]>([
    ["só falta taxa", ["unknown_processing_fee"]],
    ["só falta despesa", ["no_expenses"]],
    ["não falta nada", []],
  ])("quando %s, não há frase nem link", (_name, missing) => {
    show(read({ summary: summary(missing) }));
    const trigger = screen.queryByRole("button", MISSING);
    if (trigger) {
      act(() => trigger.click());
    }
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(screen.queryByRole("link", { ...LINK, hidden: true })).toBeNull();
  });

  it("sem conexão não há frase nem link", async () => {
    h.online = false;
    show();
    await openPanel();
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(screen.queryByRole("link", { ...LINK, hidden: true })).toBeNull();
  });

  it("com os números da cópia do aparelho não há frase nem link, mesmo com conexão", async () => {
    show(read({ serverFailed: true, source: "cache" }));
    await openPanel();
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(screen.queryByRole("link", { ...LINK, hidden: true })).toBeNull();
  });

  it("com o painel fechado o link fica em um bloco hidden, fora do Tab e do leitor de tela", () => {
    show();
    const link = screen.getByRole("link", { ...LINK, hidden: true });
    expect(link.closest("[hidden]")).not.toBeNull();
    expect(screen.queryByRole("link", LINK)).toBeNull();
  });

  it("com o painel aberto o Tab vai do botão ao link", async () => {
    show();
    const user = await openPanel();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link", LINK));
  });

  it("a conexão que cai com o foco no link leva o foco ao título", async () => {
    show();
    await openPanel();
    act(() => screen.getByRole("link", LINK).focus());
    change(() => {
      h.online = false;
    });
    expect(screen.queryByRole("link", LINK)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: "Resultado" })
    );
  });

  it("a conexão que cai com o foco no botão deixa o foco no botão", async () => {
    show();
    await openPanel();
    const trigger = screen.getByRole("button", MISSING);
    act(() => screen.getByRole("link", LINK).focus());
    act(() => trigger.focus());
    change(() => {
      h.online = false;
    });
    expect(document.activeElement).toBe(trigger);
  });
});
