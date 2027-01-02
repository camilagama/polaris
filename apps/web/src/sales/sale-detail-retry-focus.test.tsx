// @vitest-environment happy-dom
import type {
  SaleCustomerLinkReadModel,
  SaleDetailReadModel,
} from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSale = vi.fn();
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();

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

const RETRY = { name: "Tentar novamente" };
const TITLE = { level: 1, name: "Detalhe da venda" };
const BACK = { name: "Voltar para o histórico" };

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

interface Deferred {
  fail: () => void;
  succeed: () => void;
}

function pendingRead(): Deferred {
  let settle: { fail: () => void; succeed: () => void } | undefined;
  getSale.mockImplementationOnce(
    () =>
      new Promise<SaleDetailReadModel>((resolve, reject) => {
        settle = {
          fail: () => reject(new Error("falha")),
          succeed: () => resolve(detail),
        };
      })
  );
  return {
    fail: () => settle?.fail(),
    succeed: () => settle?.succeed(),
  };
}

function mountDetail() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

async function findRetry() {
  return await screen.findByRole("button", RETRY);
}

function holdFocus(control: HTMLElement) {
  control.focus();
  fireEvent.focus(control);
}

beforeEach(() => {
  for (const mock of [getSale, getCustomerLink, getCustomer, listCustomers]) {
    mock.mockReset();
  }
  getSale.mockRejectedValueOnce(new Error("falha"));
  getCustomerLink.mockResolvedValue(NO_CUSTOMER_LINK);
  getCustomer.mockResolvedValue({});
  listCustomers.mockResolvedValue({ customers: [] });
});

afterEach(cleanup);

describe("o foco do aviso de falha na leitura do detalhe da venda", () => {
  it("vai ao título já durante a leitura e fica lá quando a venda aparece", async () => {
    const second = pendingRead();
    mountDetail();
    const retry = await findRetry();
    holdFocus(retry);
    fireEvent.click(retry);
    await screen.findByText("Carregando venda…");
    expect(screen.queryByRole("button", RETRY)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
    second.succeed();
    await screen.findByText(itemName);
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });

  it("na segunda falha seguida o aviso volta, e uma nova tentativa leva o foco ao título outra vez", async () => {
    const second = pendingRead();
    const third = pendingRead();
    mountDetail();
    const firstRetry = await findRetry();
    holdFocus(firstRetry);
    fireEvent.click(firstRetry);
    await screen.findByText("Carregando venda…");
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
    second.fail();
    const secondRetry = await findRetry();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
    holdFocus(secondRetry);
    expect(document.activeElement).toBe(secondRetry);
    fireEvent.click(secondRetry);
    await screen.findByText("Carregando venda…");
    expect(screen.queryByRole("button", RETRY)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
    third.succeed();
    await screen.findByText(itemName);
    expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
  });

  it("não mexe no foco de quem já foi à seta de voltar antes de o aviso sair", async () => {
    const second = pendingRead();
    mountDetail();
    const retry = await findRetry();
    holdFocus(retry);
    const back = screen.getByRole("link", BACK);
    back.focus();
    fireEvent.click(retry);
    await screen.findByText("Carregando venda…");
    expect(document.activeElement).toBe(back);
    second.succeed();
    await screen.findByText(itemName);
    expect(document.activeElement).toBe(back);
  });

  it("na abertura normal da tela o título não recebe o foco", async () => {
    getSale.mockReset();
    getSale.mockResolvedValue(detail);
    mountDetail();
    await screen.findByText(itemName);
    expect(document.activeElement).toBe(document.body);
  });

  it("a falha na primeira leitura não leva o foco ao título sozinha", async () => {
    mountDetail();
    await findRetry();
    expect(getSale).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.body);
  });
});
