// @vitest-environment happy-dom
import type {
  SaleCustomerLinkReadModel,
  SaleDetailReadModel,
} from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";

const getSale = vi.fn();
const getCustomerLink = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { get: vi.fn(), list: vi.fn() },
    sale: {
      get: (input: unknown, options: unknown) => getSale(input, options),
      getCustomerLink: (input: unknown, options: unknown) =>
        getCustomerLink(input, options),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleDetailPage } from "./sale-detail-page";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const ITEM_LABEL = "Camiseta · Azul / M";

/** The label is drawn in two elements (the variant is a box of its own): the match is the whole text of one element. */
const itemName = (_: string, node: Element | null) =>
  node?.textContent === ITEM_LABEL;

const NO_CUSTOMER_LINK: SaleCustomerLinkReadModel = {
  current: { customerId: null, version: 0 },
  history: [],
  saleId: SALE_ID,
};
const detail: SaleDetailReadModel = {
  cancellation: null,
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
  sale: {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "49.90",
        listedUnitPrice: "55.00",
        position: 0,
        productId: "00000000-0000-4000-8000-000000000050",
        productLabel: ITEM_LABEL,
        quantity: 2,
        unitCost: null,
        variantId: "00000000-0000-4000-8000-000000000051",
      },
    ],
    payment: {
      amount: "99.80",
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
      commandId: "00000000-0000-4000-8000-000000000060",
      confirmedAt: "2026-06-10T12:00:01.000Z",
      currency: "BRL",
      id: SALE_ID,
      occurredAt: "2026-06-10T12:00:00.000Z",
      occurredOn: "2026-06-10",
      recordedAt: null,
    },
    totals: {
      discountTotal: "0.00",
      freightTotal: "0.00",
      paymentSurchargeTotal: "0.00",
      subtotal: "99.80",
      surchargeTotal: "0.00",
      totalDue: "99.80",
    },
  },
};

const serverError = { code: "INTERNAL_SERVER_ERROR" };
const retry = () => screen.queryByRole("button", { name: "Tentar novamente" });
const loading = () => screen.queryByText("Carregando venda…");
const sale = () => screen.queryByText(itemName);

/** The connection of the tab: the screen's own hook sees it drop and come back. */
let up = true;
const listeners = new Set<() => void>();

function connection(online: boolean) {
  return act(async () => {
    up = online;
    for (const listener of listeners) {
      listener();
    }
    await Promise.resolve();
  });
}

async function dropAndReturn() {
  await connection(false);
  await connection(true);
}

const page = () => (
  <StaticOrganizationProvider organization={ORGANIZATION}>
    <SaleDetailPage />
  </StaticOrganizationProvider>
);

async function openPage() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = await Promise.resolve(render(page()));
  });
  return view as ReturnType<typeof render>;
}

describe("Detalhe da venda, o que a volta da conexão lê", () => {
  beforeEach(() => {
    getSale.mockReset();
    getCustomerLink.mockReset();
    getCustomerLink.mockResolvedValue(NO_CUSTOMER_LINK);
    up = true;
    listeners.clear();
    vi.spyOn(browserConnection, "isOnline").mockImplementation(() => up);
    vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each([
    ["erro do servidor", serverError],
    ["sem resposta", new TypeError("Failed to fetch")],
  ])(
    "com a leitura que falhou (%s), a queda e volta lê uma vez e mostra a venda",
    async (_, cause) => {
      getSale.mockRejectedValueOnce(cause).mockResolvedValue(detail);
      await openPage();
      expect(retry()).not.toBeNull();

      await dropAndReturn();

      expect(getSale).toHaveBeenCalledTimes(2);
      expect(sale()).not.toBeNull();
      expect(retry()).toBeNull();
    }
  );

  it("relê também o vínculo de cliente, cortado pela mesma queda", async () => {
    getSale.mockRejectedValueOnce(serverError).mockResolvedValue(detail);
    getCustomerLink.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await openPage();

    await dropAndReturn();

    expect(getCustomerLink).toHaveBeenCalledTimes(2);
    expect(retry()).toBeNull();
  });

  it("com o erro do servidor e sem queda, não lê sozinha", async () => {
    getSale.mockRejectedValue(serverError);
    const view = await openPage();

    await act(async () => {
      view.rerender(page());
      await new Promise<void>((done) => setImmediate(done));
    });

    expect(getSale).toHaveBeenCalledTimes(1);
    expect(retry()).not.toBeNull();
  });

  it("a releitura mostra o carregamento no lugar do aviso", async () => {
    getSale
      .mockRejectedValueOnce(serverError)
      .mockReturnValue(new Promise(() => undefined));
    await openPage();

    await dropAndReturn();

    expect(loading()).not.toBeNull();
    expect(retry()).toBeNull();
  });

  it("com a venda na tela, a queda e volta não lê de novo", async () => {
    getSale.mockResolvedValue(detail);
    await openPage();
    expect(sale()).not.toBeNull();

    await dropAndReturn();

    expect(getSale).toHaveBeenCalledTimes(1);
  });
});
