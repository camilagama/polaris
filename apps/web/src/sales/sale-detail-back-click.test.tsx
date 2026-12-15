// @vitest-environment happy-dom
import type { SaleDetailReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSale = vi.fn();
const getCustomerLink = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { get: vi.fn(), list: vi.fn() },
    sale: {
      get: (input: unknown) => getSale(input),
      getCustomerLink: (input: unknown) => getCustomerLink(input),
      return: vi.fn(),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { readHistoryReturn, rememberHistoryReturn } from "./history-return";
import { SaleDetailPage } from "./sale-detail-page";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const BACK_LINK = { name: "Voltar para o histórico" };
const FILTERS = { customer: "", from: "", query: "", status: "", to: "" };

const SALE: SaleDetailReadModel = {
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
        productLabel: "Camiseta · Azul / M",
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

async function renderBackLink() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  rememberHistoryReturn(window.sessionStorage, ORGANIZATION.id, SALE_ID, {
    filters: FILTERS,
    scrollY: 120,
  });
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
  return await screen.findByRole("link", BACK_LINK);
}

const armed = () =>
  readHistoryReturn(window.sessionStorage, ORGANIZATION.id) !== null;

beforeEach(() => {
  window.sessionStorage.clear();
  getSale.mockReset();
  getCustomerLink.mockReset();
  getSale.mockResolvedValue(SALE);
  getCustomerLink.mockResolvedValue({
    current: { customerId: null, version: 0 },
    history: [],
    saleId: SALE_ID,
  });
});

afterEach(cleanup);

describe("Voltar para o histórico", () => {
  it("arma a volta ao histórico no clique comum", async () => {
    const link = await renderBackLink();
    expect(armed()).toBe(false);
    fireEvent.click(link);
    expect(armed()).toBe(true);
  });

  // O clique do meio real chega como `auxclick`, que não passa pelo onClick; este caso prova só a guarda de botão do `isPlainClick`.
  it.each([
    ["Alt-clique", { altKey: true }],
    ["Ctrl-clique", { ctrlKey: true }],
    ["Cmd-clique", { metaKey: true }],
    ["Shift-clique", { shiftKey: true }],
    ["clique com button 1", { button: 1 }],
  ])("%s não arma a volta", async (_name, init) => {
    const link = await renderBackLink();
    fireEvent.click(link, init);
    expect(armed()).toBe(false);
  });
});
