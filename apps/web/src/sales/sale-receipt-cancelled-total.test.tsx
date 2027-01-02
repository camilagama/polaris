// @vitest-environment happy-dom
import type { SaleDetailReadModel } from "@polaris/contracts";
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
const cancelSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { get: vi.fn(), list: vi.fn() },
    sale: {
      cancel: () => cancelSale(),
      get: () => getSale(),
      getCustomerLink: () => new Promise(() => undefined),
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

const CONFIRMED: SaleDetailReadModel = {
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
        chargedUnitPrice: "100.00",
        listedUnitPrice: "100.00",
        position: 0,
        productId: "00000000-0000-4000-8000-000000000050",
        productLabel: "Camiseta",
        quantity: 2,
        unitCost: null,
        variantId: "00000000-0000-4000-8000-000000000060",
      },
    ],
    payment: {
      amount: "200.00",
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
      commandId: "00000000-0000-4000-8000-000000000061",
      confirmedAt: "2026-05-10T12:00:01.000Z",
      currency: "BRL",
      id: SALE_ID,
      occurredAt: "2026-05-10T12:00:00.000Z",
      occurredOn: "2026-05-10",
      recordedAt: null,
    },
    totals: {
      discountTotal: "0.00",
      freightTotal: "0.00",
      paymentSurchargeTotal: "0.00",
      subtotal: "200.00",
      surchargeTotal: "0.00",
      totalDue: "200.00",
    },
  },
};

const CANCELLED: SaleDetailReadModel = {
  ...CONFIRMED,
  cancellation: {
    cancelledAt: "2026-06-11T12:00:00.000Z",
    cancelledBy: "Ana",
    commandId: "00000000-0000-4000-8000-000000000091",
    id: "00000000-0000-4000-8000-000000000090",
    reasonCode: "customer_request",
    reasonNote: null,
    saleId: SALE_ID,
  },
};

const WITH_RETURN: SaleDetailReadModel = {
  ...CONFIRMED,
  returnSummary: [
    {
      availableToReturn: 1,
      position: 0,
      restockedQuantity: 1,
      returnedQuantity: 1,
      sold: 2,
    },
  ],
  returns: [
    {
      commandId: "00000000-0000-4000-8000-000000000092",
      id: "00000000-0000-4000-8000-000000000093",
      items: [{ position: 0, restockedQuantity: 1, returnedQuantity: 1 }],
      reasonCode: null,
      reasonNote: null,
      returnedAt: "2026-06-11T12:00:00.000Z",
      returnedBy: "Ana",
      saleId: SALE_ID,
    },
  ],
};

const TOTAL_VALUE = /^R\$\s200,00$/;
const ACTIONS_MENU = { name: /^Ações/ };

function renderPage() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

async function receiptTotal() {
  const strip = await waitFor(() => {
    const found = document.querySelector("[data-receipt-totals]");
    if (found === null) {
      throw new Error("the receipt is not on the screen yet");
    }
    return found;
  });
  return {
    label: strip.querySelector("dt")?.textContent,
    value: strip.querySelector("dd")?.textContent,
  };
}

/** The receipt alone: the timeline also writes "Cancelada". */
const receiptRegion = () =>
  within(screen.getByRole("region", { name: "Venda" }));

const pageText = () => document.body.textContent ?? "";

beforeEach(() => {
  getSale.mockReset();
  cancelSale.mockReset().mockResolvedValue({
    replayed: false,
    restocked: [{ position: 0, quantity: 2 }],
  });
});

afterEach(cleanup);

describe("o rótulo do total no Detalhe da venda", () => {
  it("na venda cancelada diz 'Total da venda', com o mesmo valor, e 'Total devido' não aparece", async () => {
    getSale.mockResolvedValue(CANCELLED);
    renderPage();

    const total = await receiptTotal();

    expect(total.label).toBe("Total da venda");
    expect(total.value).toMatch(TOTAL_VALUE);
    expect(pageText()).not.toContain("Total devido");
  });

  it.each([
    ["confirmada", CONFIRMED],
    ["com devolução", WITH_RETURN],
  ])("na venda %s segue 'Total devido'", async (_name, detail) => {
    getSale.mockResolvedValue(detail);
    renderPage();

    const total = await receiptTotal();

    expect(total.label).toBe("Total devido");
    expect(total.value).toMatch(TOTAL_VALUE);
    expect(pageText()).not.toContain("Total da venda");
  });

  it("ao cancelar pelo próprio Detalhe, o rótulo troca junto com o selo", async () => {
    getSale.mockResolvedValueOnce(CONFIRMED).mockResolvedValue(CANCELLED);
    renderPage();
    const before = await receiptTotal();
    expect(before.label).toBe("Total devido");
    expect(receiptRegion().queryByText("Cancelada")).toBeNull();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", ACTIONS_MENU));
    await user.click(
      await screen.findByRole("menuitem", { name: "Cancelar venda" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Revisar cancelamento" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Confirmar cancelamento" })
    );
    await screen.findByRole("note", { name: "Venda cancelada" });

    const after = await receiptTotal();
    expect(receiptRegion().getByText("Cancelada")).toBeTruthy();
    expect(after.label).toBe("Total da venda");
    expect(after.value).toBe(before.value);
    expect(pageText()).not.toContain("Total devido");
  });
});
