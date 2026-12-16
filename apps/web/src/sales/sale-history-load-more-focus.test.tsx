// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  type HistoryState,
  historyLoaded,
  initialHistoryState,
  loadMoreStarted,
  moreLoaded,
  moreLoadFailed,
} from "./sale-history-model";
import { SaleHistoryPage } from "./sale-history-page";

const history = vi.hoisted(() => ({
  loadMore: vi.fn(),
  state: undefined as unknown as HistoryState,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("./pending-sales", () => ({ usePendingSales: () => [] }));
vi.mock("./use-history-period-total", () => ({
  useHistoryPeriodTotal: () => ({ kind: "none" }),
}));
vi.mock("./use-sale-history", () => ({
  useSaleHistory: (
    _organizationId: string,
    _local: unknown,
    initial: unknown
  ) => ({
    filters: initial,
    listKey: "k",
    loadMore: history.loadMore,
    reload: () => undefined,
    reloadVersion: 0,
    setFilters: () => undefined,
    state: history.state,
  }),
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "staff",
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

const FIRST_PAGE = [sale(1), sale(2)];
const NEXT_PAGE = [sale(3), sale(4)];

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <SaleHistoryPage />
  </StaticOrganizationProvider>
);

const firstPage = () =>
  historyLoaded(
    initialHistoryState(),
    { hasMore: true, sales: FIRST_PAGE },
    "k"
  );

const MORE = { name: "Carregar mais" };
const LOADING = { name: "Carregando…" };

function focusOn(element: HTMLElement) {
  element.focus();
  fireEvent.focus(element);
}

function linkOfSale(id: string) {
  const link = document.querySelector<HTMLElement>(
    `[data-sale-id="${id}"] a[href]`
  );
  if (!link) {
    throw new Error(`no link in the row ${id}`);
  }
  return link;
}

beforeEach(() => {
  history.loadMore.mockReset();
  history.state = firstPage();
});

afterEach(cleanup);

describe("Carregar mais do Histórico de vendas, o foco", () => {
  it("durante a leitura o botão segue com o foco, aria-disabled, e o segundo toque não pede outra página", () => {
    const { rerender } = render(page());
    const button = screen.getByRole("button", MORE);
    focusOn(button);
    fireEvent.click(button);
    expect(history.loadMore).toHaveBeenCalledTimes(1);

    history.state = loadMoreStarted(firstPage(), "k");
    rerender(page());

    const loading = screen.getByRole("button", LOADING);
    expect(loading).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect((button as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(button);
    expect(history.loadMore).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["na página do meio", true],
    ["na última página", false],
  ])(
    "%s, o foco vai ao primeiro controle da primeira linha nova",
    (_name, hasMore) => {
      const { rerender } = render(page());
      focusOn(screen.getByRole("button", MORE));
      history.state = loadMoreStarted(firstPage(), "k");
      rerender(page());

      history.state = moreLoaded(history.state, {
        hasMore,
        sales: NEXT_PAGE,
      });
      rerender(page());

      expect(document.activeElement).toBe(linkOfSale(NEXT_PAGE[0]?.id ?? ""));
    }
  );

  it("quem levou o foco a outro controle durante a leitura fica nele", () => {
    const { rerender } = render(page());
    focusOn(screen.getByRole("button", MORE));
    history.state = loadMoreStarted(firstPage(), "k");
    rerender(page());

    const other = linkOfSale(FIRST_PAGE[0]?.id ?? "");
    focusOn(other);
    history.state = moreLoaded(history.state, {
      hasMore: true,
      sales: NEXT_PAGE,
    });
    rerender(page());

    expect(document.activeElement).toBe(other);
  });

  it.each(["Filtrar", "Período"])(
    "durante a leitura, o foco em %s fica nele quando as vendas chegam",
    (control) => {
      const { rerender } = render(page());
      focusOn(screen.getByRole("button", MORE));
      history.state = loadMoreStarted(firstPage(), "k");
      rerender(page());

      const other = screen.getByRole("button", {
        name: (name) => name.startsWith(control),
      });
      focusOn(other);
      history.state = moreLoaded(history.state, {
        hasMore: true,
        sales: NEXT_PAGE,
      });
      rerender(page());

      expect(linkOfSale(NEXT_PAGE[0]?.id ?? "")).toBeTruthy();
      expect(document.activeElement).toBe(other);
    }
  );

  it("se a leitura falha, o foco fica no botão, que volta a Carregar mais", () => {
    const { rerender } = render(page());
    const button = screen.getByRole("button", MORE);
    focusOn(button);
    history.state = loadMoreStarted(firstPage(), "k");
    rerender(page());

    history.state = moreLoadFailed(history.state, new Error("x"));
    rerender(page());

    expect(screen.getByRole("button", MORE)).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });

  it("a página nova sem linha tira o botão e o foco vai ao título", () => {
    const { rerender } = render(page());
    focusOn(screen.getByRole("button", MORE));
    history.state = loadMoreStarted(firstPage(), "k");
    rerender(page());

    history.state = moreLoaded(history.state, { hasMore: false, sales: [] });
    rerender(page());

    expect(screen.queryByRole("button", MORE)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Histórico de vendas" })
    );
  });
});
