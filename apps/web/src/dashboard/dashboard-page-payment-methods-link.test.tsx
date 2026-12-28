// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAddress } from "../app-shell/address";
import { resolveRoute } from "../app-shell/navigation-model";
import { PHONE_QUERY } from "../lib/breakpoints";
import { StaticOrganizationProvider } from "../lib/current-organization";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { DashboardPage } from "./dashboard-page";
import type { PeriodSummaryState } from "./use-period-summary";

const NOW = new Date("2026-10-25T15:00:00.000Z");
const SENTENCE =
  "Taxa cadastrada agora vale só para as próximas vendas: escolha a forma de receber ao vender. Onde não há taxa, como no dinheiro, informe “Nenhuma”.";
const LINK = { name: "Ver formas de receber" };
const COST_SENTENCE = "Custo informado agora vale só para as próximas vendas.";
const COST_LINK = { name: "Ver estoque sem custo" };
const MISSING = { name: "Ver o que falta" };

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

type Missing = StoredPeriodSummary["quality"]["missing"];

function summary(missing: Missing): StoredPeriodSummary {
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
      anticipationFeesUnknown: missing.includes("unknown_anticipation_fee")
        ? 1
        : 0,
      itemLines: 5,
      itemLinesWithUnknownCost: missing.includes("unknown_cost") ? 3 : 0,
      level: missing.length > 0 ? "partial" : "complete",
      linkedExpenses: 0,
      missing,
      operatingExpenses: 0,
      processingFeesUnknown: missing.includes("unknown_processing_fee") ? 2 : 0,
      salesCount: 5,
    },
  };
}

function read(
  missing: Missing,
  over: Partial<PeriodSummaryState> = {}
): PeriodSummaryState {
  return {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: summary(missing),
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

const phone = () => window.matchMedia(PHONE_QUERY).matches;

/** The screen the shell would draw for the address, by the real route table. */
function Screens() {
  const { pathname, search } = useAddress();
  const route = resolveRoute(pathname, search, phone());
  if (route.kind === "page" && route.id === "dashboard") {
    return <DashboardPage />;
  }
  return <h1>{route.kind === "page" ? route.id : route.title}</h1>;
}

function show(state: PeriodSummaryState) {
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

const viewport = (width: number) =>
  (
    window as unknown as {
      happyDOM: { setViewport: (size: { width: number }) => void };
    }
  ).happyDOM.setViewport({ width });

const title = () =>
  screen.getByRole("heading", { level: 1, name: "Resultado" });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.listeners.clear();
  h.online = true;
  window.history.replaceState(null, "", "/dashboard");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  viewport(1024);
});

describe("o caminho para Formas de receber no aviso de venda sem taxa do Resultado", () => {
  it.each<[string, Missing]>([
    ["só a de processamento", ["unknown_processing_fee"]],
    ["só a de antecipação", ["unknown_anticipation_fee"]],
    ["as duas", ["unknown_processing_fee", "unknown_anticipation_fee"]],
  ])(
    "faltando %s, o painel traz a frase e o link uma vez",
    async (_name, missing) => {
      show(read(missing));
      await openPanel();
      expect(screen.getAllByText(SENTENCE)).toHaveLength(1);
      const links = screen.getAllByRole("link", LINK);
      expect(links).toHaveLength(1);
      expect(links[0]?.getAttribute("href")).toBe("/payment-profiles");
      expect(screen.getByText(SENTENCE).nextElementSibling).toBe(links[0]);
      expect(screen.queryByRole("link", COST_LINK)).toBeNull();
    }
  );

  it("com custo desconhecido junto, cada frase fica com o seu link, o custo primeiro", async () => {
    show(read(["unknown_cost", "unknown_processing_fee"]));
    await openPanel();
    const cost = screen.getByText(COST_SENTENCE);
    expect(cost.nextElementSibling).toBe(screen.getByRole("link", COST_LINK));
    expect(screen.getByRole("link", COST_LINK).nextElementSibling).toBe(
      screen.getByText(SENTENCE)
    );
    expect(screen.getByText(SENTENCE).nextElementSibling).toBe(
      screen.getByRole("link", LINK)
    );
  });

  it.each([
    ["no computador", 1024, "/configuracoes"],
    ["no celular", 360, "/configuracoes?aba=formas-de-receber"],
  ])(
    "%s o link abre Formas de receber sem recarregar, e Voltar retorna",
    async (_name, width, address) => {
      viewport(width);
      show(read(["unknown_processing_fee"]));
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
        address
      );
      expect(
        screen.getByRole("heading", { level: 1, name: "payment-profiles" })
      ).toBeTruthy();

      act(() => window.history.back());
      await waitFor(() => expect(title()).toBeTruthy());
      expect(window.location.pathname).toBe("/dashboard");
    }
  );

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["botão do meio", { button: 1 }],
  ])("com %s o clique é do navegador", async (_name, init) => {
    show(read(["unknown_processing_fee"]));
    await openPanel();
    const push = vi.spyOn(window.history, "pushState");
    let preventedByApp: boolean | null = null;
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

  it.each<[string, PeriodSummaryState]>([
    ["sem taxa desconhecida", read(["unknown_cost", "no_expenses"])],
    ["sem nada faltando", read([])],
    [
      "com os números da cópia do aparelho",
      read(["unknown_processing_fee", "unknown_anticipation_fee"], {
        serverFailed: true,
        source: "cache",
      }),
    ],
  ])("%s não há frase nem link", (_name, state) => {
    show(state);
    expect(
      screen.getByRole("region", { name: "Qualidade dos dados" })
    ).toBeTruthy();
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(screen.queryByRole("link", { ...LINK, hidden: true })).toBeNull();
  });

  it("sem conexão não há frase nem link", () => {
    h.online = false;
    show(read(["unknown_processing_fee"]));
    expect(screen.getByRole("button", MISSING)).toBeTruthy();
    expect(screen.queryByText(SENTENCE)).toBeNull();
    expect(screen.queryByRole("link", { ...LINK, hidden: true })).toBeNull();
  });

  it.each<[string, Missing]>([
    ["com um link", ["unknown_processing_fee"]],
    ["com os dois", ["unknown_cost", "unknown_processing_fee"]],
  ])(
    "%s, a conexão que cai com o foco no link leva o foco ao título",
    async (_name, missing) => {
      show(read(missing));
      await openPanel();
      act(() => screen.getByRole("link", LINK).focus());
      change(() => {
        h.online = false;
      });
      expect(screen.queryByRole("link", LINK)).toBeNull();
      expect(document.activeElement).toBe(title());
    }
  );

  it("o link de custo com o foco que sai, com os dois na tela, também leva o foco ao título", async () => {
    show(read(["unknown_cost", "unknown_processing_fee"]));
    await openPanel();
    act(() => screen.getByRole("link", COST_LINK).focus());
    change(() => {
      h.state = read(["unknown_processing_fee"]);
    });
    expect(screen.queryByRole("link", COST_LINK)).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("o link que fica guarda o foco quando o outro sai", async () => {
    show(read(["unknown_cost", "unknown_processing_fee"]));
    await openPanel();
    act(() => screen.getByRole("link", LINK).focus());
    change(() => {
      h.state = read(["unknown_processing_fee"]);
    });
    expect(document.activeElement).toBe(screen.getByRole("link", LINK));
  });

  it("quem passou de um link ao outro não é levado ao título quando o primeiro sai", async () => {
    show(read(["unknown_cost", "unknown_processing_fee"]));
    await openPanel();
    act(() => screen.getByRole("link", COST_LINK).focus());
    act(() => screen.getByRole("link", LINK).focus());
    act(() => screen.getByRole("link", LINK).blur());
    change(() => {
      h.state = read(["unknown_processing_fee"]);
    });
    expect(document.activeElement).toBe(document.body);
  });
});
