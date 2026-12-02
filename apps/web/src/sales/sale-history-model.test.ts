import type {
  SaleDetailReadModel,
  SaleListEntryReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  cancelOffer,
  canLoadMore,
  detailLoadErrorMessage,
  emptyHistoryFilters,
  HISTORY_STATUS_FILTERS,
  type HistoryState,
  historyListCount,
  historyListRequest,
  historyLoaded,
  historyLoadFailed,
  historyLoading,
  historyRows,
  historyTotal,
  historyView,
  initialHistoryState,
  loadMoreStarted,
  loadMoreView,
  moreLoaded,
  moreLoadFailed,
  nextOffset,
  SALES_PAGE_SIZE,
  saleDetailHref,
  saleDetailView,
  saleTimelineEvents,
  statusFromState,
} from "./sale-history-model";

const organizationId = "org_1";
const NEXT_YEAR_TEXT = /^\d{2}\/06\/2027 · \d{2}:\d{2}$/;
const SALE_YEAR_TEXT = /^\d{2}\/06\/2026 · \d{2}:\d{2}$/;
const timePattern = /\d{2}:\d{2}/;
const ana = "a0000000-0000-4000-8000-000000000001";
const gone = "d0000000-0000-4000-8000-000000000004";

function id(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function entry(
  n: number,
  overrides: Partial<SaleListEntryReadModel> = {}
): SaleListEntryReadModel {
  return {
    cancelledAt: null,
    confirmedAt: "2026-05-01T12:00:01.000Z",
    customerId: null,
    customerName: null,
    hasReturns: false,
    id: id(n),
    itemCount: 2,
    occurredAt: "2026-05-01T12:00:00.000Z",
    occurredOn: "2026-05-01",
    paymentMethod: "pix",
    status: "confirmed",
    totalDue: "1234.5",
    ...overrides,
  };
}

const KEY = "filtro-a";

function loaded(
  sales: SaleListEntryReadModel[],
  hasMore = false
): HistoryState {
  return historyLoaded(initialHistoryState(), { hasMore, sales }, KEY);
}

describe("list load states", () => {
  it("starts loading", () => {
    expect(historyView(initialHistoryState())).toEqual({ kind: "loading" });
  });

  it("explains an empty history and links to the new sale screen", () => {
    const view = historyView(loaded([]));
    expect(view).toMatchObject({ href: "/sales", kind: "empty" });
    expect(view).toMatchObject({
      clearFilters: false,
      message: "Nenhuma venda ainda.",
      support: "Registre a primeira venda para vê-la aqui.",
    });
  });

  it("reports an error, with the generic forbidden message", () => {
    const state = historyLoadFailed(
      initialHistoryState(),
      { code: "FORBIDDEN" },
      KEY
    );
    expect(historyView(state)).toEqual({
      kind: "error",
      message: "Sua conta não tem acesso a esta loja ou a esta ação.",
    });
  });

  it("re-reading the first page drops a load-more in flight and keeps the list", () => {
    const busy = loadMoreStarted(loaded([entry(2), entry(1)], true), KEY);
    expect(busy.loadingMore).toBe(true);
    const state = historyLoading(busy);
    expect(state.loadingMore).toBe(false);
    expect(state.list).toBe("ready");
    expect(state.hasMore).toBe(true);
    expect(state.sales.map((sale) => sale.id)).toEqual([id(2), id(1)]);
    expect(canLoadMore(state, KEY)).toBe(false);
  });

  it("keeps the list in the server order, newest first", () => {
    const rows = historyRows(loaded([entry(3), entry(2), entry(1)]));
    expect(rows.map((row) => row.id)).toEqual([id(3), id(2), id(1)]);
  });
});

describe("the list is read for one filter", () => {
  const OTHER = "filtro-b";

  it("hides the button, not disables it, once the filter in force is another one", () => {
    const state = loaded([entry(1)], true);
    expect(canLoadMore(state, OTHER)).toBe(false);
    expect(loadMoreView(state, OTHER).visible).toBe(false);
    expect(loadMoreStarted(state, OTHER)).toBe(state);
  });

  it("hides the button while the first page is read again, and says so", () => {
    const state = historyLoading(loaded([entry(1)], true));
    expect(state.sales).toHaveLength(1);
    expect(canLoadMore(state, KEY)).toBe(false);
    expect(loadMoreView(state, KEY)).toMatchObject({
      refreshFailed: false,
      refreshing: true,
      visible: false,
    });
  });

  it("a first page for another filter replaces rows, key and offset together", () => {
    const state = historyLoaded(
      historyLoading(loaded([entry(1), entry(2)], true)),
      { hasMore: true, sales: [entry(9)] },
      OTHER
    );
    expect(state.sales.map((sale) => sale.id)).toEqual([id(9)]);
    expect(nextOffset(state)).toBe(1);
    expect(canLoadMore(state, KEY)).toBe(false);
    expect(canLoadMore(state, OTHER)).toBe(true);
  });

  it("a failed read for another filter drops the old rows and shows the list error", () => {
    const state = historyLoadFailed(
      historyLoading(loaded([entry(1)], true)),
      new TypeError("x"),
      OTHER
    );
    expect(state.sales).toEqual([]);
    expect(historyView(state).kind).toBe("error");
    expect(loadMoreView(state, OTHER).visible).toBe(false);
  });

  it("a failed read for the same filter keeps the rows, hides the button and flags them as possibly old", () => {
    const state = historyLoadFailed(
      historyLoading(loaded([entry(1)], true)),
      new TypeError("x"),
      KEY
    );
    expect(historyView(state).kind).toBe("ready");
    expect(loadMoreView(state, KEY)).toMatchObject({
      error: null,
      refreshFailed: true,
      refreshing: false,
      visible: false,
    });
    expect(canLoadMore(state, KEY)).toBe(false);
    expect(historyLoading(state).refresh).toBe("loading");
  });
});

describe("pagination", () => {
  it("offers more only when the server says so and nothing is loading", () => {
    const state = loaded([entry(1), entry(2)], true);
    expect(canLoadMore(state, KEY)).toBe(true);
    expect(nextOffset(state)).toBe(2);
    expect(loadMoreView(state, KEY)).toMatchObject({
      busy: false,
      label: "Carregar mais",
      visible: true,
    });
    expect(canLoadMore(loaded([entry(1)], false), KEY)).toBe(false);
    expect(loadMoreView(loaded([entry(1)], false), KEY).visible).toBe(false);
    expect(canLoadMore(initialHistoryState(), KEY)).toBe(false);
  });

  it("guards against a second load while one is running", () => {
    const first = loadMoreStarted(loaded([entry(1)], true), KEY);
    expect(first.loadingMore).toBe(true);
    expect(canLoadMore(first, KEY)).toBe(false);
    expect(loadMoreStarted(first, KEY)).toBe(first);
    expect(loadMoreView(first, KEY)).toMatchObject({
      busy: true,
      label: "Carregando…",
    });
  });

  it("appends the next page, skipping sales already shown", () => {
    const first = loadMoreStarted(loaded([entry(3), entry(2)], true), KEY);
    const next = moreLoaded(first, {
      hasMore: false,
      sales: [entry(2), entry(1)],
    });
    expect(next.sales.map((sale) => sale.id)).toEqual([id(3), id(2), id(1)]);
    expect(next.hasMore).toBe(false);
    expect(next.loadingMore).toBe(false);
  });

  it("keeps the list and shows an error when loading more fails", () => {
    const state = moreLoadFailed(
      loadMoreStarted(loaded([entry(1)], true), KEY),
      {
        code: "SERVICE_UNAVAILABLE",
      }
    );
    expect(state.sales).toHaveLength(1);
    expect(state.loadingMore).toBe(false);
    expect(loadMoreView(state, KEY).error).toContain("mais vendas");
    expect(canLoadMore(state, KEY)).toBe(true);
  });

  it("replaces the list when the first page is reloaded", () => {
    const state = historyLoaded(
      loaded([entry(1), entry(2)], true),
      { hasMore: false, sales: [entry(9)] },
      KEY
    );
    expect(state.sales.map((sale) => sale.id)).toEqual([id(9)]);
  });
});

describe("rows", () => {
  it("shows status, total, method, item count and the detail link", () => {
    const [confirmed, cancelled] = historyRows(
      loaded([
        entry(1),
        entry(2, {
          cancelledAt: "2026-05-03T12:00:00.000Z",
          itemCount: 1,
          paymentMethod: "credit_card",
          status: "cancelled",
        }),
      ])
    );
    expect(confirmed).toMatchObject({
      detailHref: `/sales/detail?saleId=${id(1)}`,
      itemCountText: "2 itens",
      methodText: "Pix",
      statusLabel: "Confirmada",
      statusTone: "confirmed",
      totalText: "R$ 1.234,50",
    });
    expect(cancelled).toMatchObject({
      itemCountText: "1 item",
      methodText: "Crédito",
      statusLabel: "Cancelada",
      statusTone: "cancelled",
    });
    expect(saleDetailHref(id(1))).toBe(`/sales/detail?saleId=${id(1)}`);
  });

  it("writes the item count with the thousands separator", () => {
    const [row] = historyRows(loaded([entry(1, { itemCount: 1234 })]));
    expect(row?.itemCountText).toBe("1.234 itens");
  });

  it("writes the method of every sale with the short names of the choice cards of Vender", () => {
    const methods = [
      "pix",
      "cash",
      "credit_card",
      "debit_card",
      "bank_transfer",
      "other",
    ] as const;
    const rows = historyRows(
      loaded(methods.map((paymentMethod, n) => entry(n, { paymentMethod })))
    );
    expect(rows.map((row) => row.methodText)).toEqual([
      "Pix",
      "Dinheiro",
      "Crédito",
      "Débito",
      "Transferência",
      "Outro",
    ]);
  });

  it("joins the methods of a sale paid in two parts by position, equal methods included", () => {
    const rows = historyRows(
      loaded([
        entry(1, {
          paymentMethod: "pix",
          paymentMethods: ["pix", "credit_card"],
        }),
        entry(2, {
          paymentMethod: "pix",
          paymentMethods: ["pix", "pix"],
        }),
        entry(3, {
          paymentMethod: "bank_transfer",
          paymentMethods: ["bank_transfer", "other"],
        }),
      ])
    );
    expect(rows.map((row) => row.methodText)).toEqual([
      "Pix + Crédito",
      "Pix + Pix",
      "Transferência + Outro",
    ]);
    expect(rows.map((row) => row.splitPayment)).toEqual([true, true, true]);
  });

  it("keeps the method alone for a sale of one part, with or without the list of methods", () => {
    const rows = historyRows(
      loaded([
        entry(1, { paymentMethod: "cash", paymentMethods: ["cash"] }),
        entry(2, { paymentMethod: "cash" }),
      ])
    );
    expect(rows.map((row) => row.methodText)).toEqual(["Dinheiro", "Dinheiro"]);
    expect(rows.map((row) => row.splitPayment)).toEqual([false, false]);
  });

  it("badges a sale that has returns, keeping its status", () => {
    const [plain, withReturns, cancelled] = historyRows(
      loaded([
        entry(1),
        entry(2, { hasReturns: true }),
        entry(3, { hasReturns: true, status: "cancelled" }),
      ])
    );
    expect(plain?.returnsBadge).toBeNull();
    expect(withReturns).toMatchObject({
      returnsBadge: "Com devoluções",
      statusLabel: "Confirmada",
    });
    expect(cancelled?.statusLabel).toBe("Cancelada");
  });

  it("describes a missing payment method", () => {
    expect(
      historyRows(loaded([entry(1, { paymentMethod: null })]))[0]?.methodText
    ).toBe("Pagamento não informado");
  });

  it("shows the customer's name from the list itself, never contact data", () => {
    const rows = historyRows(
      loaded([
        entry(1),
        entry(2, { customerId: ana, customerName: "Ana Souza" }),
        entry(3, { customerId: gone, customerName: null }),
      ])
    );
    expect(rows.map((row) => row.customerText)).toEqual([
      "Sem cliente",
      "Ana Souza",
      "Cliente indisponível",
    ]);
    expect(JSON.stringify(rows)).not.toContain("example.com");
  });

  it("draws the circle of the row with the customer's first and last initials, or nothing without a name", () => {
    const rows = historyRows(
      loaded([
        entry(1),
        entry(2, { customerId: ana, customerName: "ana Souza" }),
        entry(3, { customerId: gone, customerName: "Madalena" }),
        entry(4, { customerId: gone, customerName: null }),
      ])
    );
    expect(rows.map((row) => row.customerInitials)).toEqual([
      "",
      "AS",
      "M",
      "",
    ]);
  });

  it("shows the commercial date and the time, not just an instant", () => {
    const [row] = historyRows(
      loaded([
        entry(1, {
          confirmedAt: "2026-05-01T12:00:01.000Z",
          occurredAt: "2026-05-01T12:00:00.000Z",
          occurredOn: "2026-05-01",
        }),
      ])
    );
    expect(row?.dateText).toBe("01/05/2026");
    expect(row?.timeText).toMatch(timePattern);
    expect(row?.backdated).toBe(false);
  });

  it("marks a sale dated before the day it was confirmed", () => {
    const [row] = historyRows(
      loaded([
        entry(1, {
          confirmedAt: "2026-05-10T15:00:00.000Z",
          occurredAt: "2026-05-03T15:00:00.000Z",
          occurredOn: "2026-05-03",
        }),
      ])
    );
    expect(row).toMatchObject({ backdated: true, dateText: "03/05/2026" });
  });
});

describe("filters", () => {
  const filters = { ...emptyHistoryFilters };

  it("sends only the filters in use, with the paging", () => {
    expect(historyListRequest(organizationId, filters, 0)).toEqual({
      limit: SALES_PAGE_SIZE,
      offset: 0,
      organizationId,
    });
    expect(
      historyListRequest(
        organizationId,
        {
          customer: "  ana ",
          from: "2026-05-01",
          query: " camiseta ",
          status: "with_returns",
          to: "2026-05-31",
        },
        50
      )
    ).toEqual({
      customerQuery: "ana",
      limit: SALES_PAGE_SIZE,
      occurredFrom: "2026-05-01",
      occurredTo: "2026-05-31",
      offset: 50,
      organizationId,
      query: "camiseta",
      status: "with_returns",
    });
  });

  it("offers confirmed, cancelled and with-returns statuses", () => {
    expect(HISTORY_STATUS_FILTERS.map(([, label]) => label)).toEqual([
      "Todas",
      "Confirmadas",
      "Canceladas",
      "Com devoluções",
    ]);
  });

  it("counts a period as one filter and ignores blank text", () => {
    expect(activeFilterCount(filters)).toBe(0);
    expect(
      activeFilterCount({ ...filters, from: "2026-05-01", to: "2026-05-31" })
    ).toBe(1);
    expect(activeFilterCount({ ...filters, customer: "   ", query: " " })).toBe(
      0
    );
    expect(
      activeFilterCount({
        customer: "ana",
        from: "2026-05-01",
        query: "x",
        status: "cancelled",
        to: "",
      })
    ).toBe(4);
  });

  it("explains an empty result differently when filters are active", () => {
    expect(historyView(loaded([]), filters)).toMatchObject({
      clearFilters: false,
      href: "/sales",
      kind: "empty",
    });
    const filtered = historyView(loaded([]), {
      ...filters,
      status: "cancelled",
    });
    expect(filtered).toMatchObject({
      clearFilters: true,
      href: null,
      kind: "empty",
    });
    expect("message" in filtered && filtered.message).toContain("filtros");
  });
});

describe("the count beside the title of the list", () => {
  const countOf = (sales: SaleListEntryReadModel[], hasMore = false) =>
    historyListCount(historyView(loaded(sales, hasMore)), hasMore);

  it("counts the rows on the screen, the cancelled ones included", () => {
    const sales = [
      ...Array.from({ length: 7 }, (_, n) => entry(n + 1)),
      entry(8, {
        cancelledAt: "2026-05-02T12:00:00.000Z",
        status: "cancelled",
      }),
    ];
    expect(countOf(sales)).toBe("8 vendas, 1 cancelada");
    expect(historyTotal(sales).countText).toBe("7 vendas");
  });

  it("is a list of cancelled ones only: the rows, not the zero of the sum", () => {
    const cancelled = [1, 2].map((n) =>
      entry(n, { cancelledAt: "2026-05-02T12:00:00.000Z", status: "cancelled" })
    );
    expect(countOf(cancelled)).toBe("2 vendas, 2 canceladas");
    expect(historyTotal(cancelled).countText).toBe("0 vendas");
  });

  it("says the singular, and 'há mais' while another page is pending", () => {
    expect(countOf([entry(1)])).toBe("1 venda");
    expect(countOf([entry(1), entry(2), entry(3), entry(4)], true)).toBe(
      "4 vendas · há mais"
    );
  });

  it("writes the thousands with a separator, as Produtos does", () => {
    const sales = Array.from({ length: 1234 }, (_, n) => entry(n + 1));
    expect(countOf(sales, true)).toBe("1.234 vendas · há mais");
    expect(countOf(sales)).toBe("1.234 vendas");
    expect(historyTotal(sales, true).countText).toBe("1.234 vendas · há mais");
  });

  it("writes the thousands of cancelled ones in the note, as the count does", () => {
    const cancelled = Array.from({ length: 1234 }, (_, n) =>
      entry(n + 1, {
        cancelledAt: "2026-05-02T12:00:00.000Z",
        status: "cancelled",
      })
    );
    expect(historyTotal([entry(5000), ...cancelled]).noteText).toBe(
      "1.234 canceladas ficam fora da soma."
    );
    expect(historyTotal([entry(1), ...cancelled.slice(0, 1)]).noteText).toBe(
      "1 cancelada fica fora da soma."
    );
  });

  it("is empty while the list loads or failed, and zero for a list with no result", () => {
    expect(historyListCount(historyView(initialHistoryState()), false)).toBe(
      ""
    );
    expect(
      historyListCount(
        historyView(
          historyLoadFailed(initialHistoryState(), { code: "FORBIDDEN" }, KEY)
        ),
        false
      )
    ).toBe("");
    expect(
      historyListCount(
        historyView(loaded([]), {
          ...emptyHistoryFilters,
          status: "cancelled",
        }),
        false
      )
    ).toBe("0 vendas");
  });
});

describe("sale detail", () => {
  const detail = (
    cancellation: SaleDetailReadModel["cancellation"],
    extra: Partial<Pick<SaleDetailReadModel, "returnSummary" | "returns">> = {}
  ): SaleDetailReadModel => ({
    cancellation,
    customer: { customerId: null, version: 0 },
    returnSummary: [
      {
        availableToReturn: 2,
        position: 0,
        restockedQuantity: 0,
        returnedQuantity: 0,
        sold: 2,
      },
    ],
    returns: [],
    ...extra,
    sale: {
      adjustments: [
        {
          amount: "10.98",
          kind: "discount",
          percentage: "10.000000",
          position: 0,
          valueType: "percentage",
        },
      ],
      items: [
        {
          chargedUnitPrice: "49.90",
          listedUnitPrice: "55.00",
          position: 0,
          productId: id(50),
          productLabel: "Camiseta — Azul / M",
          quantity: 2,
          unitCost: null,
          variantId: id(51),
        },
      ],
      payment: {
        amount: "88.82",
        anticipationFee: {
          amount: "0.00",
          fixedAmount: null,
          mode: "not_applicable",
          percentage: null,
        },
        anticipationRequested: false,
        expectedSettlementDays: null,
        installmentPlan: null,
        installments: null,
        method: "pix",
        paymentProfileId: null,
        paymentProfileName: null,
        paymentProfileRuleId: null,
        paymentProfileVersion: null,
        processingFee: {
          amount: null,
          fixedAmount: null,
          mode: "unknown",
          percentage: null,
        },
      },
      sale: {
        commandId: id(60),
        confirmedAt: "2026-05-01T12:00:01.000Z",
        currency: "BRL",
        id: id(70),
        occurredAt: "2026-05-01T12:00:00.000Z",
        occurredOn: "2026-05-01",
        recordedAt: null,
      },
      totals: {
        discountTotal: "10.98",
        freightTotal: "0.00",
        paymentSurchargeTotal: "0.00",
        subtotal: "99.80",
        surchargeTotal: "0.00",
        totalDue: "88.82",
      },
    },
  });

  it("shows a confirmed sale in full and offers the cancellation", () => {
    const view = saleDetailView(detail(null));
    expect(view).toMatchObject({
      canCancel: true,
      cancellation: null,
      saleId: id(70),
      statusLabel: "Confirmada",
      statusTone: "confirmed",
    });
    expect(view.sale.items[0]).toMatchObject({
      costText: "Custo desconhecido. Margem indeterminada.",
      label: "Camiseta — Azul / M",
    });
    expect(view.sale.totals.map((row) => row.value)).toEqual([
      "R$ 99,80",
      "-R$ 10,98",
      "R$ 88,82",
    ]);
    const processing = view.sale.paymentDetails.find(
      (row) => row.label === "Taxa de processamento"
    );
    expect(processing).toMatchObject({
      tone: "unknown",
      value: "desconhecida — não é zero",
    });
    expect(view.sale.saleDetails.map((row) => row.label)).toEqual([
      "Venda",
      "Data da venda",
      "Confirmada no servidor",
    ]);
  });

  it("never offers a second cancellation while the detail is read again after a return (U-20)", () => {
    const open = saleDetailView(detail(null));
    expect(cancelOffer(open, false)).toBe("panel");
    expect(cancelOffer(open, true)).toBe("waiting");
    const cancelled = saleDetailView(
      detail({
        cancelledAt: "2026-05-02T12:00:00.000Z",
        cancelledBy: "user_1",
        commandId: id(80),
        id: id(81),
        reasonCode: "other",
        reasonNote: null,
        saleId: id(70),
      })
    );
    expect(cancelOffer(cancelled, false)).toBe("none");
    expect(cancelOffer(cancelled, true)).toBe("none");
  });

  it("shows the cancellation, keeps the snapshot and stops offering to cancel", () => {
    const view = saleDetailView(
      detail({
        cancelledAt: "2026-05-02T12:00:00.000Z",
        cancelledBy: "user_1",
        commandId: id(80),
        id: id(81),
        reasonCode: "other",
        reasonNote: "Troca de loja",
        saleId: id(70),
      })
    );
    expect(view.canCancel).toBe(false);
    expect(view.statusLabel).toBe("Cancelada");
    expect(view.statusTone).toBe("cancelled");
    expect(view.cancellation?.rows.map((row) => row.label)).toEqual([
      "Cancelada em",
      "Motivo",
      "Observação",
      "Estoque",
    ]);
    expect(view.cancellation?.rows[1]?.value).toBe("Outro");
    expect(view.cancellation?.rows[2]?.value).toBe("Troca de loja");
    expect(view.cancellation?.rows[3]?.value).toBe(
      "Voltou item a item, pelo custo registrado em cada item, exceto item de produto removido."
    );
    expect(view.sale.items).toHaveLength(1);
    expect(view.sale.totals.at(-1)?.value).toBe("R$ 88,82");
  });

  it("says no reason was informed and omits an empty note", () => {
    const view = saleDetailView(
      detail({
        cancelledAt: "2026-05-02T12:00:00.000Z",
        cancelledBy: "user_1",
        commandId: id(80),
        id: id(81),
        reasonCode: null,
        reasonNote: null,
        saleId: id(70),
      })
    );
    expect(view.cancellation?.rows.map((row) => row.label)).toEqual([
      "Cancelada em",
      "Motivo",
      "Estoque",
    ]);
    expect(view.cancellation?.rows[1]?.value).toBe("Sem motivo informado");
  });

  const partial: Pick<SaleDetailReadModel, "returnSummary" | "returns"> = {
    returnSummary: [
      {
        availableToReturn: 1,
        position: 0,
        restockedQuantity: 0,
        returnedQuantity: 1,
        sold: 2,
      },
    ],
    returns: [
      {
        commandId: id(90),
        id: id(91),
        items: [{ position: 0, restockedQuantity: 0, returnedQuantity: 1 }],
        reasonCode: "defective",
        reasonNote: "Rasgada",
        returnedAt: "2026-05-02T12:00:00.000Z",
        returnedBy: "user_1",
        saleId: id(70),
      },
      {
        commandId: id(92),
        id: id(93),
        items: [{ position: 0, restockedQuantity: 1, returnedQuantity: 1 }],
        reasonCode: null,
        reasonNote: null,
        returnedAt: "2026-05-03T12:00:00.000Z",
        returnedBy: "user_1",
        saleId: id(70),
      },
    ],
  };

  it("offers a return, and no cancellation, while units remain after a return", () => {
    const view = saleDetailView(detail(null, partial));
    expect(view.hasReturns).toBe(true);
    expect(view.returnsBadge).toBe("Com devoluções");
    expect(view.statusLabel).toBe("Confirmada");
    expect(view.canReturn).toBe(true);
    expect(view.canCancel).toBe(false);
    expect(view.cancelBlockedReason).toContain("já tem devoluções");
    expect(view.allReturnedMessage).toBeNull();
    expect(view.returnRows[0]).toMatchObject({
      available: 1,
      label: "Camiseta — Azul / M",
      returned: 1,
      sold: 2,
    });
  });

  it("lists the returns newest first with reason, note and per-item quantities", () => {
    const view = saleDetailView(detail(null, partial));
    expect(view.returnsHistory.map((item) => item.id)).toEqual([
      id(93),
      id(91),
    ]);
    expect(view.returnsHistory[1]).toMatchObject({
      noteText: "Rasgada",
      reasonText: "Item com defeito",
    });
    expect(view.returnsHistory[1]?.lines[0]?.text).toBe(
      "Camiseta — Azul / M: devolvidas 1 · voltaram ao estoque 0"
    );
    expect(view.returnsHistory[0]?.reasonText).toBe("Sem motivo informado");
    expect(view.returnsHistory[0]?.noteText).toBeNull();
  });

  it("writes thousands with a dot in the per-item return lines", () => {
    const view = saleDetailView(
      detail(null, {
        ...partial,
        returns: [
          {
            commandId: id(90),
            id: id(91),
            reasonCode: null,
            reasonNote: null,
            returnedAt: "2026-05-02T12:00:00.000Z",
            returnedBy: "user_1",
            saleId: id(70),
            items: [
              { position: 0, restockedQuantity: 1200, returnedQuantity: 1234 },
            ],
          },
        ],
      })
    );
    expect(view.returnsHistory[0]?.lines[0]?.text).toBe(
      "Camiseta — Azul / M: devolvidas 1.234 · voltaram ao estoque 1.200"
    );
  });

  it("says everything was returned when nothing is available", () => {
    const view = saleDetailView(
      detail(null, {
        ...partial,
        returnSummary: [
          {
            availableToReturn: 0,
            position: 0,
            restockedQuantity: 1,
            returnedQuantity: 2,
            sold: 2,
          },
        ],
      })
    );
    expect(view.canReturn).toBe(false);
    expect(view.allReturnedMessage).toBe(
      "Todas as unidades já foram devolvidas."
    );
    expect(view.canCancel).toBe(false);
  });

  it("offers a return but no cancel block for a sale without returns", () => {
    const view = saleDetailView(detail(null));
    expect(view.canReturn).toBe(true);
    expect(view.canCancel).toBe(true);
    expect(view.cancelBlockedReason).toBeNull();
    expect(view.returnsBadge).toBeNull();
    expect(view.returnsHistory).toEqual([]);
  });

  it("does not offer returns on a cancelled sale", () => {
    const view = saleDetailView(
      detail({
        cancelledAt: "2026-05-02T12:00:00.000Z",
        cancelledBy: "user_1",
        commandId: id(80),
        id: id(81),
        reasonCode: null,
        reasonNote: null,
        saleId: id(70),
      })
    );
    expect(view.canReturn).toBe(false);
    expect(view.canCancel).toBe(false);
    expect(view.cancelBlockedReason).toBeNull();
  });

  it("maps load failures", () => {
    expect(
      detailLoadErrorMessage({
        code: "NOT_FOUND",
        data: { reason: "sale_not_found" },
      })
    ).toContain("não foi encontrada");
    expect(detailLoadErrorMessage({ code: "FORBIDDEN" })).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(detailLoadErrorMessage(new Error("x"))).toContain(
      "Não foi possível carregar"
    );
  });

  describe("saleTimelineEvents", () => {
    const at = (
      occurredAt: string,
      confirmedAt: string,
      extra: Partial<Pick<SaleDetailReadModel, "returns">> = {},
      cancelledAt: string | null = null
    ): SaleDetailReadModel => {
      const base = detail(
        cancelledAt === null
          ? null
          : {
              cancelledAt,
              cancelledBy: "user_1",
              commandId: id(80),
              id: id(81),
              reasonCode: null,
              reasonNote: null,
              saleId: id(70),
            },
        extra
      );
      return {
        ...base,
        sale: {
          ...base.sale,
          sale: { ...base.sale.sale, confirmedAt, occurredAt },
        },
      };
    };
    const returnAt = (n: number, returnedAt: string) => ({
      commandId: id(n),
      id: id(n + 1),
      items: [{ position: 0, restockedQuantity: 0, returnedQuantity: 1 }],
      reasonCode: null,
      reasonNote: null,
      returnedAt,
      returnedBy: "user_1",
      saleId: id(70),
    });
    const kinds = (view: SaleDetailReadModel) =>
      saleTimelineEvents(view).map((event) => event.kind);

    it("lists the four kinds newest first", () => {
      const view = at(
        "2026-06-10T12:00:00.000Z",
        "2026-06-10T12:10:00.000Z",
        { returns: [returnAt(90, "2026-06-12T12:00:00.000Z")] },
        "2026-06-22T05:14:00.000Z"
      );
      expect(saleTimelineEvents(view).map((event) => event.label)).toEqual([
        "Cancelada",
        "Devolução",
        "Confirmada no servidor",
        "Venda feita",
      ]);
    });

    it("breaks a tie of instants as Cancelada, Devolução, Confirmada no servidor, Venda feita", () => {
      const same = "2026-06-10T12:05:00.000Z";
      const view = at(
        "2026-06-10T12:00:00.000Z",
        same,
        { returns: [returnAt(90, "2026-06-10T12:05:00Z")] },
        "2026-06-10T12:05:00.000Z"
      );
      expect(kinds(view)).toEqual([
        "cancelled",
        "return",
        "registered",
        "sale",
      ]);
    });

    it("orders returns made at the same instant the same way every time", () => {
      const instant = "2026-06-11T12:00:00.000Z";
      const view = at("2026-06-10T12:00:00.000Z", "2026-06-10T12:00:00.000Z", {
        returns: [returnAt(94, instant), returnAt(90, instant)],
      });
      expect(saleTimelineEvents(view).map((event) => event.key)).toEqual([
        `return-${id(91)}`,
        `return-${id(95)}`,
        "sale",
      ]);
    });

    it("puts Confirmada no servidor in only when the server took the sale 60 s or more after it happened", () => {
      const occurred = "2026-06-10T12:00:00.000Z";
      expect(kinds(at(occurred, "2026-06-10T12:00:59.999Z"))).toEqual(["sale"]);
      expect(kinds(at(occurred, "2026-06-10T12:00:59.000Z"))).toEqual(["sale"]);
      expect(kinds(at(occurred, "2026-06-10T12:01:00.000Z"))).toEqual([
        "registered",
        "sale",
      ]);
      expect(kinds(at(occurred, "2026-06-10T11:59:00.000Z"))).toEqual(["sale"]);
    });

    it("measures the 60 s by instant, not by calendar day", () => {
      expect(
        kinds(at("2026-06-10T23:59:30.000Z", "2026-06-11T00:00:29.000Z"))
      ).toEqual(["sale"]);
      expect(
        kinds(at("2026-06-10T23:59:30.000Z", "2026-06-11T00:00:30.000Z"))
      ).toEqual(["registered", "sale"]);
      expect(
        kinds(at("2026-06-10T12:00:00.000Z", "2026-06-11T12:00:00.000Z"))
      ).toEqual(["registered", "sale"]);
    });

    it("gives a plain sale one event and a sale with a return or a cancellation two", () => {
      const plain = at("2026-06-10T12:00:00.000Z", "2026-06-10T12:00:01.000Z");
      expect(saleTimelineEvents(plain)).toHaveLength(1);
      expect(
        kinds(
          at("2026-06-10T12:00:00.000Z", "2026-06-10T12:00:01.000Z", {
            returns: [returnAt(90, "2026-06-11T12:00:00.000Z")],
          })
        )
      ).toEqual(["return", "sale"]);
      expect(
        kinds(
          at(
            "2026-06-10T12:00:00.000Z",
            "2026-06-10T12:00:01.000Z",
            {},
            "2026-06-11T12:00:00.000Z"
          )
        )
      ).toEqual(["cancelled", "sale"]);
    });

    it("colors only the state of the sale", () => {
      const open = at("2026-06-10T12:00:00.000Z", "2026-06-10T12:10:00.000Z", {
        returns: [returnAt(90, "2026-06-12T12:00:00.000Z")],
      });
      expect(saleTimelineEvents(open).map((event) => event.tone)).toEqual([
        "muted",
        "muted",
        "sale",
      ]);
      const cancelled = at(
        "2026-06-10T12:00:00.000Z",
        "2026-06-10T12:10:00.000Z",
        {},
        "2026-06-22T05:14:00.000Z"
      );
      expect(saleTimelineEvents(cancelled).map((event) => event.tone)).toEqual([
        "cancelled",
        "muted",
        "muted",
      ]);
    });

    it("writes dd/mm/aaaa and time on every line, the year included even in the sale's own year", () => {
      const view = at(
        "2026-06-10T12:00:00.000Z",
        "2026-06-10T12:10:00.000Z",
        {},
        "2027-06-22T12:00:00.000Z"
      );
      const [cancelled, registered, sale] = saleTimelineEvents(view);
      expect(cancelled?.timeText).toMatch(NEXT_YEAR_TEXT);
      expect(registered?.timeText).toMatch(SALE_YEAR_TEXT);
      expect(sale?.timeText).toMatch(SALE_YEAR_TEXT);
    });
  });
});

describe("the situation that travels in the navigation state", () => {
  it("takes a situation that narrows the list and ignores anything else", () => {
    for (const [value] of HISTORY_STATUS_FILTERS) {
      expect(statusFromState(value)).toBe(value);
    }
    for (const value of [
      undefined,
      null,
      "",
      "Confirmed",
      "paid",
      " confirmed",
      1,
      {},
      ["confirmed"],
    ]) {
      expect(statusFromState(value), JSON.stringify(value)).toBe("");
    }
  });
});
