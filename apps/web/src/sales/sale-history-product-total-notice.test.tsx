// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  emptyHistoryFilters,
  type HistoryFilters,
  historyFooterView,
  PERIOD_TOTAL_FAILED_NOTICE,
  SCREEN_TOTAL_LABEL,
} from "./sale-history-model";
import { SaleHistoryPage } from "./sale-history-page";
import { armHistoryReturn, rememberHistoryReturn } from "./history-return";

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: { periodSummary: () => new Promise(() => undefined) },
    sale: { list: () => list() },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));

// the whole page mounts here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const NOTICE = "O total soma a venda inteira, com os outros itens.";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const sale = (
  n: number,
  overrides: Partial<SaleListEntryReadModel> = {}
): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-06-10T12:00:01.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  itemCount: 2,
  occurredAt: "2026-06-10T12:00:00.000Z",
  occurredOn: "2026-06-10",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "480.00",
  ...overrides,
});

const PRODUCT: HistoryFilters = { ...emptyHistoryFilters, query: "Batom" };

const view = (
  overrides: Partial<Parameters<typeof historyFooterView>[0]> = {}
) =>
  historyFooterView({
    filters: PRODUCT,
    listLoading: false,
    offline: false,
    read: { status: "idle" },
    sales: [sale(1), sale(2, { status: "cancelled" })],
    ...overrides,
  });

describe("historyFooterView com o filtro Produto vendido", () => {
  it("avisa que o total soma a venda inteira, com o rótulo e o valor de sempre", () => {
    expect(view()).toEqual({
      count: "",
      hasHelp: false,
      label: SCREEN_TOTAL_LABEL,
      note: "",
      notice: NOTICE,
      value: "R$ 480,00",
      valueLoading: false,
    });
  });

  it.each<[string, Partial<HistoryFilters>]>([
    ["período de duas pontas", { from: "2026-06-01", to: "2026-06-15" }],
    ["só o começo do período", { from: "2026-06-01" }],
    ["período de mais de um ano", { from: "2024-01-01", to: "2026-06-15" }],
    ["cliente pelo nome", { customer: "Ana" }],
    ["um cliente só", { customer: "Ana", customerId: sale(9).id }],
    ["situação Confirmadas", { status: "confirmed" }],
    ["situação Com devoluções", { status: "with_returns" }],
  ])("vale junto com %s", (_, filters) => {
    expect(view({ filters: { ...PRODUCT, ...filters } }).notice).toBe(NOTICE);
  });

  it.each<[string, Partial<Parameters<typeof historyFooterView>[0]>]>([
    ["sem produto", { filters: emptyHistoryFilters }],
    [
      "só com espaços no produto",
      { filters: { ...emptyHistoryFilters, query: "   " } },
    ],
    ["sem conexão", { offline: true }],
    ["carregando", { listLoading: true }],
    ["com a lista vazia", { sales: [] }],
    ["só com canceladas", { sales: [sale(2, { status: "cancelled" })] }],
    ["com as linhas lidas para outro filtro", { staleRows: true }],
  ])("não aparece %s", (_, overrides) => {
    expect(view(overrides).notice).toBe("");
  });

  it("a falha da leitura do total continua na frente", () => {
    expect(view({ read: { status: "failed" } }).notice).toBe(
      PERIOD_TOTAL_FAILED_NOTICE
    );
  });
});

const FILTERED_PILL = /^Produto vendido: Batom, editar$/;

function openFilteredByProduct() {
  rememberHistoryReturn(sessionStorage, ORGANIZATION.id, sale(1).id, {
    filters: PRODUCT,
    scrollY: 0,
  });
  armHistoryReturn(sessionStorage, sale(1).id);
  window.history.replaceState(null, "", "/sales/history");
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleHistoryPage />
    </StaticOrganizationProvider>
  );
}

const footerStatus = () =>
  document.querySelector('[data-list-total] [role="status"]');

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-06-20T15:00:00Z"), toFake: ["Date"] });
  sessionStorage.clear();
  list.mockReset().mockResolvedValue({ hasMore: false, sales: [sale(1)] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o aviso no rodapé do Histórico", () => {
  it("é o texto da região de status que o rodapé já tem", async () => {
    openFilteredByProduct();

    await waitFor(() => expect(footerStatus()?.textContent).toBe(NOTICE));

    expect(screen.getAllByText(NOTICE)).toHaveLength(1);
    expect(screen.getByText(NOTICE)).toBe(footerStatus());
  });

  it("sai enquanto as linhas na tela são de outro produto e volta na mesma região", async () => {
    openFilteredByProduct();
    await waitFor(() => expect(footerStatus()?.textContent).toBe(NOTICE));
    const region = footerStatus();
    let answer: (page: unknown) => void = () => undefined;
    list.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );

    fireEvent.click(screen.getByRole("button", { name: FILTERED_PILL }));
    fireEvent.change(screen.getByRole("textbox", { name: "Produto vendido" }), {
      target: { value: "Perfume" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Pronto" }));

    await waitFor(() => expect(region?.textContent).toBe(""));
    expect(footerStatus()).toBe(region);
    answer({ hasMore: false, sales: [sale(3)] });
    await waitFor(() => expect(region?.textContent).toBe(NOTICE));
    expect(footerStatus()).toBe(region);
  });
});
