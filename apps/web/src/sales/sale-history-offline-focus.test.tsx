// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  emptyHistoryFilters,
  type HistoryState,
  historyLoaded,
  initialHistoryState,
} from "./sale-history-model";
import { SaleHistoryPage } from "./sale-history-page";

const history = vi.hoisted(() => ({
  online: true,
  state: undefined as unknown as HistoryState,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({ online: history.online }),
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));
vi.mock("./use-history-period-total", () => ({
  useHistoryPeriodTotal: () => ({ kind: "none" }),
}));
vi.mock("./use-sale-history", () => ({
  useSaleHistory: () => ({
    filters: { ...emptyHistoryFilters, from: "2026-10-01", to: "2026-10-31" },
    listKey: "k",
    loadMore: () => undefined,
    reload: () => undefined,
    reloadVersion: 0,
    setFilters: () => undefined,
    state: history.state,
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const sale = (n: number): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:01.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: `0199c2d0-0000-7000-8000-000000002${String(n).padStart(3, "0")}`,
  itemCount: 1,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <SaleHistoryPage />
  </StaticOrganizationProvider>
);

const RESULT_LINK = /Ver o resultado deste período/;
const FILTER = /Filtrar/;

const title = () =>
  screen.getByRole("heading", { name: "Histórico de vendas" });
const saleLinks = () => screen.getAllByRole("link");
const resultLink = () => screen.getByRole("button", { name: RESULT_LINK });
const filterButton = () => screen.getByRole("button", { name: FILTER });

function focusing(element: HTMLElement) {
  element.focus();
  fireEvent.focus(element);
}

function connectionDrops(rerender: (ui: React.ReactElement) => void) {
  history.online = false;
  rerender(page());
}

beforeEach(() => {
  history.online = true;
  history.state = historyLoaded(
    initialHistoryState(),
    { hasMore: false, sales: [sale(1), sale(2)] },
    "k"
  );
});

afterEach(cleanup);

describe("o foco do Histórico quando a conexão cai", () => {
  it("vai ao título quando o foco estava numa venda", () => {
    const { rerender } = render(page());
    const link = saleLinks()[1] as HTMLElement;
    focusing(link);
    connectionDrops(rerender);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(document.activeElement).toBe(title());
  });

  it("vai ao título quando o foco estava no link para o Resultado", () => {
    const { rerender } = render(page());
    focusing(resultLink());
    connectionDrops(rerender);
    expect(screen.queryByRole("button", { name: RESULT_LINK })).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("vai ao título quando o foco passou de uma venda a outra antes da queda", () => {
    const { rerender } = render(page());
    focusing(saleLinks()[0] as HTMLElement);
    focusing(saleLinks()[1] as HTMLElement);
    connectionDrops(rerender);
    expect(document.activeElement).toBe(title());
  });

  it("não puxa o foco ao título de quem foi de uma venda ao Carregar mais", () => {
    history.state = historyLoaded(
      initialHistoryState(),
      { hasMore: true, sales: [sale(1), sale(2)] },
      "k"
    );
    const { rerender } = render(page());
    focusing(saleLinks()[0] as HTMLElement);
    const more = screen.getByRole("button", { name: "Carregar mais" });
    focusing(more);
    connectionDrops(rerender);
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Carregar mais" })
    );
  });

  it("não mexe no foco de um filtro que continua na tela", () => {
    const { rerender } = render(page());
    focusing(saleLinks()[0] as HTMLElement);
    const filter = filterButton();
    filter.focus();
    connectionDrops(rerender);
    expect(document.activeElement).toBe(filterButton());
  });

  it("não mexe no foco de quem não estava em nada", () => {
    const { rerender } = render(page());
    connectionDrops(rerender);
    expect(document.activeElement).toBe(document.body);
  });

  it("não puxa o foco ao título quando quem o largou não foi a outro campo", () => {
    const { rerender } = render(page());
    const link = saleLinks()[0] as HTMLElement;
    focusing(link);
    link.blur();
    connectionDrops(rerender);
    expect(document.activeElement).toBe(document.body);
  });

  it("não mexe no foco quando a conexão volta", () => {
    history.online = false;
    const { rerender } = render(page());
    const filter = filterButton();
    filter.focus();
    history.online = true;
    rerender(page());
    expect(document.activeElement).toBe(filterButton());
    (document.activeElement as HTMLElement).blur();
    rerender(page());
    expect(document.activeElement).toBe(document.body);
  });

  it("a conexão que volta não leva ao título quem estava no corpo", () => {
    history.online = false;
    const { rerender } = render(page());
    title().focus();
    title().blur();
    history.online = true;
    rerender(page());
    expect(document.activeElement).toBe(document.body);
  });
});
