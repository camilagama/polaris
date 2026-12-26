// @vitest-environment happy-dom
import { renderHook, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearFirstSteps,
  rememberedFirstSteps,
} from "../app-shell/first-steps";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { ChecklistBlock } from "./home-figures";
import { forgetLargeCatalog, rememberLargeCatalog } from "./home-inventory";
import { useHome } from "./use-home";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ZONE = "America/Sao_Paulo";
const NOW = new Date("2026-10-23T15:00:00.000Z");
const DAY = 86_400_000;

const calls = vi.hoisted(() => ({ balances: vi.fn() }));

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => false },
  useConnectionReturn: () => true,
  workerAnswers: async () => true,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: { list: async () => ({ goals: [] }) },
    inventory: { listBalances: (input: unknown) => calls.balances(input) },
    report: {
      dailySales: () => Promise.reject(new Error("series not under test")),
      periodSummary: async (input: { from: string; to: string }) =>
        emptySummary(input),
    },
    sale: { list: async () => ({ hasMore: false, sales: [] }) },
  },
}));

function emptySummary(period: { from: string; to: string }) {
  const daily: { date: string; netSales: string; salesCount: number }[] = [];
  for (
    let time = Date.parse(`${period.from}T00:00:00.000Z`);
    time <= Date.parse(`${period.to}T00:00:00.000Z`);
    time += DAY
  ) {
    daily.push({
      date: new Date(time).toISOString().slice(0, 10),
      netSales: "0.00",
      salesCount: 0,
    });
  }
  return {
    cards: {
      items: 0,
      marginPercent: null,
      netSales: "0.00",
      operatingResult: "0.00",
      salesCount: 0,
      ticket: "0.00",
    },
    chain: Object.fromEntries(
      [
        "anticipationFees",
        "cogs",
        "commercialSurcharges",
        "contributionMargin",
        "discounts",
        "estimatedOperatingResult",
        "grossProfit",
        "grossSales",
        "linkedExpenses",
        "netSales",
        "operatingExpenses",
        "processingFees",
        "returns",
      ].map((key) => [key, "0.00"])
    ),
    daily,
    generatedAt: NOW.toISOString(),
    period,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 0,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 0,
    },
  };
}

interface Variant {
  product: string;
  quantity?: number;
  status?: "active" | "archived";
}

const archived = (product: string, quantity = 0): Variant => ({
  product,
  quantity,
  status: "archived",
});
const active = (product: string, quantity = 0): Variant => ({
  product,
  quantity,
});
const many = (count: number, make: (product: string) => Variant) =>
  Array.from({ length: count }, (_, index) => make(`bulk-${index}`));

/** The server's list, in the order of the catalog given: archived products only with `productStatus: "all"`. */
function serve(catalog: Variant[]) {
  calls.balances.mockImplementation(
    (input: { limit: number; productStatus?: string; stock?: string }) => {
      const rows = catalog.filter(
        (variant) =>
          (input.productStatus === "all" || variant.status !== "archived") &&
          (input.stock !== "with_stock" || (variant.quantity ?? 0) > 0) &&
          (input.stock !== "without_stock" || (variant.quantity ?? 0) === 0)
      );
      return Promise.resolve({
        entries: rows.slice(0, input.limit).map((variant) => ({
          movingAverageCost: "5.00",
          productId: variant.product,
          productStatus: variant.status ?? "active",
          quantity: variant.quantity ?? 0,
        })),
        nextCursor: rows.length > input.limit ? "mais" : null,
      });
    }
  );
}

const narrowProductRead = () =>
  calls.balances.mock.calls
    .map(([input]) => input as Record<string, unknown>)
    .filter((input) => input.limit === 1 && input.stock === undefined);

let mounted: { unmount: () => void } | null = null;

async function checklist() {
  const hook = renderHook(() => useHome(ORG, "owner", ZONE));
  mounted = hook;
  await waitFor(() =>
    expect(hook.result.current.state.checklist.status).not.toBe("loading")
  );
  const block = hook.result.current.state.checklist;
  hook.unmount();
  if (block.status !== "ready" || block.data === null) {
    throw new Error("the store never sold: there is a checklist");
  }
  return block.data;
}

const rendered = (data: Awaited<ReturnType<typeof checklist>>) =>
  renderToStaticMarkup(<ChecklistBlock checklist={data} />);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  calls.balances.mockReset();
  forgetLargeCatalog();
  window.sessionStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.useRealTimers();
});

describe("o 1º produto do Início é o primeiro ativo", () => {
  it("arquivado primeiro, ativo depois: o 1º produto é o ativo e o passo é 'Dar entrada no estoque'", async () => {
    serve([archived("old", 7), active("live")]);

    const data = await checklist();
    const html = rendered(data);

    expect(data).toEqual({ firstProductId: "live", hasStock: false });
    expect(html).toContain('href="/inventory?filtro=sem-saldo"');
    expect(html).not.toContain("produto=old");
  });

  it('caminho curto (catálogo com próxima página): pede productStatus "active" e acha o ativo', async () => {
    serve([...many(101, archived), active("live")]);

    const data = await checklist();

    expect(narrowProductRead()).toEqual([
      { limit: 1, organizationId: ORG, productStatus: "active" },
    ]);
    expect(data).toEqual({ firstProductId: "live", hasStock: false });
    expect(rendered(data)).toContain('href="/inventory?filtro=sem-saldo"');
  });

  it.each([
    ["lista larga", [archived("old", 7), archived("older")]],
    ["caminho curto", many(101, archived)],
  ])(
    "só arquivados (%s): passo 'Cadastrar o 1º produto' com as duas saídas, e o anel do menu em 1 de 3",
    async (_path, catalog) => {
      serve(catalog);

      const data = await checklist();
      const html = rendered(data);

      expect(data).toEqual({ firstProductId: null, hasStock: false });
      expect(html).toContain('href="/products?novo=1"');
      expect(html).toContain('href="/products?importar=1"');
      expect(html).not.toContain("Dar entrada no estoque");
      expect(rememberedFirstSteps(ORG)).toBe(1);
    }
  );
});

describe("a lista larga e o caminho curto respondem igual para a mesma loja", () => {
  it.each([
    ["catálogo vazio", []],
    ["só arquivados", [archived("old", 4), archived("older")]],
    [
      "arquivado antes do ativo sem saldo",
      [archived("old", 7), active("live")],
    ],
    [
      "arquivado antes de dois ativos, o segundo com saldo",
      [archived("old"), active("live"), active("stocked", 2)],
    ],
    ["ativo antes do arquivado", [active("live"), archived("old", 3)]],
  ])("%s", async (_name, catalog) => {
    serve(catalog);

    const wide = await checklist();
    expect(narrowProductRead()).toHaveLength(0);
    calls.balances.mockClear();
    rememberLargeCatalog(ORG);
    const narrow = await checklist();

    expect(narrowProductRead()).toHaveLength(1);
    expect(narrow).toEqual(wide);
  });
});
