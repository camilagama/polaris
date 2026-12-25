// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
  SaleDetailReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleDetailPage } from "./sale-detail-page";

const getSale = vi.fn();
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const unassignCustomer = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: () => getCustomer(),
      list: () => new Promise(() => undefined),
    },
    sale: {
      get: () => getSale(),
      getCustomerLink: () => getCustomerLink(),
      unassignCustomer: () => unassignCustomer(),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

// the whole page mounts here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const CUSTOMER_ID = "00000000-0000-4000-8000-000000000080";

const LINK: SaleCustomerLinkReadModel = {
  current: { customerId: CUSTOMER_ID, version: 1 },
  history: [],
  saleId: SALE_ID,
};
const CUSTOMER: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  email: null,
  id: CUSTOMER_ID,
  name: "Bruno",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: null,
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};
const DETAIL: SaleDetailReadModel = {
  cancellation: null,
  customer: { customerId: CUSTOMER_ID, version: 1 },
  returnSummary: [
    {
      availableToReturn: 1,
      position: 0,
      restockedQuantity: 0,
      returnedQuantity: 0,
      sold: 1,
    },
  ],
  returns: [],
  sale: {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "50.00",
        listedUnitPrice: "50.00",
        position: 0,
        productId: "00000000-0000-4000-8000-000000000050",
        productLabel: "Camiseta",
        quantity: 1,
        unitCost: null,
        variantId: "00000000-0000-4000-8000-000000000051",
      },
    ],
    payment: {
      amount: "50.00",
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
      subtotal: "50.00",
      surchargeTotal: "0.00",
      totalDue: "50.00",
    },
  },
};

const ACTIONS_MENU = { name: /^Ações/ };
const CHANGE = { name: "Trocar cliente" };
const REMOVE = { name: "Remover cliente" };
const RETRY = { name: "Tentar novamente" };

function renderPage() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

const customerLine = () =>
  document.querySelector("[data-sale-customer]") as HTMLElement;

async function removeTheCustomer() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", ACTIONS_MENU));
  await user.click(await screen.findByRole("menuitem", REMOVE));
  await user.click(await screen.findByRole("button", REMOVE));
  return user;
}

beforeEach(() => {
  getSale.mockReset().mockResolvedValue(DETAIL);
  getCustomerLink.mockReset().mockResolvedValue(LINK);
  getCustomer.mockReset().mockResolvedValue(CUSTOMER);
  unassignCustomer.mockReset();
});

afterEach(cleanup);

describe("o cliente no Detalhe da venda", () => {
  it("quando o nome não vem, a linha diz a falha sem mandar tentar de novo e oferece o botão", async () => {
    getCustomer.mockRejectedValue(new Error("rede"));
    renderPage();

    const retry = await screen.findByRole("button", RETRY);

    expect(customerLine().contains(retry)).toBe(true);
    expect(customerLine().textContent).toContain("Não foi possível");
    expect(customerLine().textContent).not.toContain("Tente novamente");
  });

  it("Tentar novamente lê o nome outra vez", async () => {
    getCustomer
      .mockRejectedValueOnce(new Error("rede"))
      .mockResolvedValue(CUSTOMER);
    renderPage();

    await userEvent.click(await screen.findByRole("button", RETRY));

    await waitFor(() =>
      expect(customerLine().textContent).toContain("Cliente:Bruno")
    );
  });

  it("com cliente na venda o menu oferece trocar e remover", async () => {
    renderPage();
    await screen.findByText("Bruno", { selector: "[role=status]" });

    await userEvent.click(screen.getByRole("button", ACTIONS_MENU));

    expect(await screen.findByRole("menuitem", CHANGE)).toBeTruthy();
    expect(screen.getByRole("menuitem", REMOVE)).toBeTruthy();
  });

  it("enquanto a remoção está indo, trocar e remover ficam desligados no menu", async () => {
    unassignCustomer.mockReturnValue(new Promise(() => undefined));
    renderPage();
    const user = await removeTheCustomer();
    await waitFor(() => expect(unassignCustomer).toHaveBeenCalledTimes(1));

    await user.click(screen.getByRole("button", ACTIONS_MENU));
    const menu = await screen.findByRole("menu");

    for (const name of [CHANGE, REMOVE]) {
      expect(
        within(menu).getByRole("menuitem", name).getAttribute("aria-disabled")
      ).toBe("true");
    }
  });

  it("quando a remoção falha, a página diz o que houve", async () => {
    unassignCustomer.mockRejectedValue(new Error("rede"));
    renderPage();

    await removeTheCustomer();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "Não foi possível concluir agora. Recarregamos o estado da venda para você conferir antes de tentar novamente."
    );
    expect(customerLine().textContent).toContain("Bruno");
  });
});
