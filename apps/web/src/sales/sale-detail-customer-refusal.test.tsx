// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
  SaleDetailReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BRUNO_OPTION = /^Bruno /;
const getSale = vi.fn();
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();
const assignCustomer = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      assignCustomer: (input: unknown) => assignCustomer(input),
      get: (input: unknown) => getSale(input),
      getCustomerLink: (input: unknown) => getCustomerLink(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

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
const ACTIONS_MENU = { name: /^Ações/ };
const ASSIGN = "Associar cliente";
const COMPLETE =
  "Outra pessoa alterou o cliente desta venda. Recarregamos o estado atual; nada foi alterado agora. Revise e tente novamente.";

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

function versionConflict() {
  return Object.assign(new Error("conflito"), {
    code: "CONFLICT",
    data: { reason: "sale_customer_link_version_conflict" },
  });
}

beforeEach(() => {
  for (const mock of [
    getSale,
    getCustomerLink,
    getCustomer,
    listCustomers,
    assignCustomer,
  ]) {
    mock.mockReset();
  }
  getSale.mockResolvedValue(detail);
  getCustomerLink.mockResolvedValue(NO_CUSTOMER_LINK);
  getCustomer.mockResolvedValue(CUSTOMER);
  listCustomers.mockResolvedValue({ customers: [CUSTOMER] });
  assignCustomer.mockRejectedValue(versionConflict());
});

afterEach(cleanup);

describe("a recusa do cliente na página da venda", () => {
  it("chega ao leitor de tela como alerta, com a frase completa", async () => {
    window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
    render(
      <StaticOrganizationProvider organization={ORGANIZATION}>
        <SaleDetailPage />
      </StaticOrganizationProvider>
    );
    await screen.findByText(itemName);
    await userEvent.click(await screen.findByRole("button", ACTIONS_MENU));
    await userEvent.click(
      await screen.findByRole("menuitem", { name: ASSIGN })
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      await within(dialog).findByRole("combobox", { name: "Cliente" })
    );
    await userEvent.click(
      await screen.findByRole("option", { name: BRUNO_OPTION })
    );
    await userEvent.click(within(dialog).getByRole("button", { name: ASSIGN }));

    await waitFor(() =>
      expect(within(dialog).getByRole("alert").textContent).toContain(COMPLETE)
    );
    expect(assignCustomer).toHaveBeenCalledTimes(1);
  });
});
