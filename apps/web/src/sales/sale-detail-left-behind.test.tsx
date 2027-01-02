// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
  SaleDetailReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSale = vi.fn();
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();
const pauses: Array<() => void> = [];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown, options: unknown) => getCustomer(input, options),
      list: (input: unknown, options: unknown) => listCustomers(input, options),
    },
    sale: {
      get: (input: unknown, options: unknown) => getSale(input, options),
      getCustomerLink: (input: unknown, options: unknown) =>
        getCustomerLink(input, options),
    },
  },
}));
vi.mock("../lib/read-with-retry", async () => {
  const actual = await vi.importActual<typeof import("../lib/read-with-retry")>(
    "../lib/read-with-retry"
  );
  return {
    ...actual,
    readWithRetry: <T,>(
      read: (signal: AbortSignal) => Promise<T>,
      options: Parameters<typeof actual.readWithRetry>[1]
    ) =>
      actual.readWithRetry(read, {
        ...options,
        isOnline: () => true,
        mayRetry: () => true,
        wait: () =>
          new Promise<void>((resolve) => {
            pauses.push(resolve);
          }),
      }),
  };
});

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleDetailPage } from "./sale-detail-page";

vi.setConfig({ testTimeout: 20_000 });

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

const CUSTOMER_ID = "00000000-0000-4000-8000-000000000080";
const CUSTOMER: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  email: null,
  id: CUSTOMER_ID,
  name: "Bruno",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "+55 11 99999-0000",
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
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

const ABORT_CHECK_MS = 250;

function transientFailure() {
  return new TypeError("Failed to fetch");
}

function signalOf(call: number, mock: ReturnType<typeof vi.fn>): AbortSignal {
  const options = mock.mock.calls[call]?.[1] as { signal: AbortSignal };
  return options.signal;
}

function mountDetail() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

async function letTheWaitEnd() {
  await waitFor(() => expect(pauses.length).toBeGreaterThan(0));
  for (const resolve of pauses.splice(0)) {
    resolve();
  }
}

beforeEach(() => {
  pauses.length = 0;
  for (const mock of [getSale, getCustomerLink, getCustomer, listCustomers]) {
    mock.mockReset();
  }
  getSale.mockResolvedValue(detail);
  getCustomerLink.mockResolvedValue(NO_CUSTOMER_LINK);
  getCustomer.mockResolvedValue(CUSTOMER);
  listCustomers.mockResolvedValue({ customers: [CUSTOMER] });
});

afterEach(cleanup);

describe("a leitura do detalhe da venda deixada para trás", () => {
  it("falha passageira e a pessoa sai: o detalhe não lê de novo", async () => {
    getSale.mockRejectedValue(transientFailure());
    getCustomerLink.mockRejectedValue(transientFailure());
    const view = mountDetail();
    await waitFor(() => expect(getSale).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(pauses.length).toBe(2));
    view.unmount();
    for (const resolve of pauses.splice(0)) {
      resolve();
    }
    await new Promise((done) => setTimeout(done, 50));
    expect(getSale).toHaveBeenCalledTimes(1);
    expect(getCustomerLink).toHaveBeenCalledTimes(1);
  });

  it("leitura em curso: sair cancela o signal", async () => {
    getSale.mockReturnValue(new Promise(() => undefined));
    getCustomerLink.mockReturnValue(new Promise(() => undefined));
    const view = mountDetail();
    await waitFor(() => expect(getSale).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(1));
    const saleSignal = signalOf(0, getSale);
    const linkSignal = signalOf(0, getCustomerLink);
    expect(saleSignal.aborted).toBe(false);
    view.unmount();
    await waitFor(
      () => {
        expect(saleSignal.aborted).toBe(true);
        expect(linkSignal.aborted).toBe(true);
      },
      { timeout: ABORT_CHECK_MS * 4 }
    );
  });

  it("sem sair, a segunda tentativa responde e a tela mostra os dados", async () => {
    getSale.mockRejectedValueOnce(transientFailure()).mockResolvedValue(detail);
    mountDetail();
    await waitFor(() => expect(getSale).toHaveBeenCalledTimes(1));
    await letTheWaitEnd();
    await screen.findByText(itemName);
    expect(getSale).toHaveBeenCalledTimes(2);
  });

  it("na montagem dupla do StrictMode a tela lê e mostra os dados", async () => {
    window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
    render(
      <StrictMode>
        <StaticOrganizationProvider organization={ORGANIZATION}>
          <SaleDetailPage />
        </StaticOrganizationProvider>
      </StrictMode>
    );
    await screen.findByText(itemName);
    expect(await screen.findByText("Cliente:")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
