// @vitest-environment happy-dom
import type { SaleDetailReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  rememberPreviousWindow,
  reusablePreviousWindow,
} from "../home/previous-window-copy";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  clearPeriodSummaryCaches,
  type StoredPeriodSummary,
} from "../lib/period-summary-cache";
import { SaleDetailPage } from "./sale-detail-page";

const getSale = vi.fn();
const cancelSale = vi.fn();
const returnSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { get: vi.fn(), list: vi.fn() },
    sale: {
      cancel: () => cancelSale(),
      get: () => getSale(),
      getCustomerLink: () => new Promise(() => undefined),
      return: () => returnSale(),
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
const ITEMS = ["Camiseta", "Boné"];

const DETAIL: SaleDetailReadModel = {
  cancellation: null,
  customer: { customerId: null, version: 0 },
  returnSummary: ITEMS.map((_item, position) => ({
    availableToReturn: 2,
    position,
    restockedQuantity: 0,
    returnedQuantity: 0,
    sold: 2,
  })),
  returns: [],
  sale: {
    adjustments: [],
    items: ITEMS.map((productLabel, position) => ({
      chargedUnitPrice: "50.00",
      listedUnitPrice: "50.00",
      position,
      productId: `00000000-0000-4000-8000-00000000005${position}`,
      productLabel,
      quantity: 2,
      unitCost: null,
      variantId: `00000000-0000-4000-8000-00000000006${position}`,
    })),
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
      commandId: "00000000-0000-4000-8000-000000000060",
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
  ...DETAIL,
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
const ALL_RETURNED: SaleDetailReadModel = {
  ...DETAIL,
  returnSummary: DETAIL.returnSummary.map((line) => ({
    ...line,
    availableToReturn: 0,
    restockedQuantity: 2,
    returnedQuantity: 2,
  })),
  returns: [
    {
      commandId: "00000000-0000-4000-8000-000000000092",
      id: "00000000-0000-4000-8000-000000000093",
      items: DETAIL.returnSummary.map((line) => ({
        position: line.position,
        restockedQuantity: 2,
        returnedQuantity: 2,
      })),
      reasonCode: null,
      reasonNote: null,
      returnedAt: "2026-06-11T12:00:00.000Z",
      returnedBy: "Ana",
      saleId: SALE_ID,
    },
  ],
};
const CANCEL_RESULT = {
  replayed: false,
  restocked: [{ position: 0, quantity: 2 }],
};
const RETURN_RESULT = {
  lines: [{ position: 0, restockedQuantity: 1, returnedQuantity: 1 }],
  replayed: false,
};

const ACTIONS_MENU = { name: /^Ações/ };
const CANCEL_SALE = { name: "Cancelar venda" };
const REGISTER_RETURN = { name: "Registrar devolução" };
const RETURNED_FIELD = { name: "Devolver agora: Camiseta (até 2)" };
const UPDATING = "Atualizando a venda…";
const RELOADED = "Recarregamos os dados";
const NOTHING_LEFT = "Todas as unidades já foram devolvidas.";

function renderPage() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

/** A read the test answers when it wants to. */
function heldRead() {
  let answer: (detail: SaleDetailReadModel) => void = () => undefined;
  const promise = new Promise<SaleDetailReadModel>((resolve) => {
    answer = resolve;
  });
  return {
    answer: (detail: SaleDetailReadModel) => act(async () => answer(detail)),
    promise,
  };
}

async function confirmCancel() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", ACTIONS_MENU));
  await user.click(await screen.findByRole("menuitem", CANCEL_SALE));
  await user.click(
    await screen.findByRole("button", { name: "Revisar cancelamento" })
  );
  await user.click(
    await screen.findByRole("button", { name: "Confirmar cancelamento" })
  );
  await waitFor(() => expect(cancelSale).toHaveBeenCalled());
}

async function confirmReturn() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", ACTIONS_MENU));
  await user.click(await screen.findByRole("menuitem", REGISTER_RETURN));
  fireEvent.change(await screen.findByRole("textbox", RETURNED_FIELD), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar devolução" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Confirmar devolução" })
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

const pageText = () => document.body.textContent ?? "";

beforeEach(() => {
  clearPeriodSummaryCaches(null);
  getSale.mockReset().mockResolvedValue(DETAIL);
  cancelSale.mockReset().mockResolvedValue(CANCEL_RESULT);
  returnSale.mockReset().mockResolvedValue(RETURN_RESULT);
});

afterEach(cleanup);

describe("o Detalhe da venda depois de cancelar ou devolver", () => {
  it("o aviso do cancelamento conta os itens da venda que voltaram ao estoque", async () => {
    renderPage();

    await confirmCancel();

    await waitFor(() =>
      expect(pageText()).toContain("devolvido em 1 de 2 itens")
    );
  });

  it("enquanto a venda é lida de novo, o menu não oferece cancelar outra vez", async () => {
    const second = heldRead();
    getSale.mockResolvedValueOnce(DETAIL).mockReturnValue(second.promise);
    renderPage();
    await confirmCancel();
    await screen.findByText(UPDATING);

    await userEvent.click(screen.getByRole("button", ACTIONS_MENU));

    expect(await screen.findByRole("menuitem", REGISTER_RETURN)).toBeTruthy();
    expect(screen.queryByRole("menuitem", CANCEL_SALE)).toBeNull();
  });

  it("uma recusa não diz que a venda está sendo atualizada", async () => {
    const second = heldRead();
    getSale.mockResolvedValueOnce(DETAIL).mockReturnValue(second.promise);
    cancelSale.mockRejectedValue(
      Object.assign(new Error("recusa"), {
        code: "CONFLICT",
        data: { reason: "sale_already_cancelled" },
      })
    );
    renderPage();

    await confirmCancel();
    await screen.findAllByText(RELOADED, { exact: false });

    expect(getSale).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(UPDATING)).toBeNull();
  });

  it("uma recusa relida com sucesso mantém o aviso que diz que os dados foram recarregados", async () => {
    const second = heldRead();
    getSale.mockResolvedValueOnce(DETAIL).mockReturnValue(second.promise);
    cancelSale.mockRejectedValue(
      Object.assign(new Error("recusa"), {
        code: "CONFLICT",
        data: { reason: "sale_already_cancelled" },
      })
    );
    renderPage();
    await confirmCancel();
    await waitFor(() => expect(getSale).toHaveBeenCalledTimes(2));

    await second.answer(CANCELLED);

    expect(screen.getByRole("note", { name: "Venda cancelada" })).toBeTruthy();
    expect(pageText()).toContain(RELOADED);
  });

  it("uma leitura atrasada não passa por cima da mais nova", async () => {
    const slow = heldRead();
    getSale
      .mockResolvedValueOnce(DETAIL)
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValue(ALL_RETURNED);
    renderPage();
    await confirmReturn();
    await confirmReturn();
    await screen.findByText(NOTHING_LEFT);

    await slow.answer(DETAIL);

    expect(screen.getByText(NOTHING_LEFT)).toBeTruthy();
  });

  it.each([
    ["de um mês fechado, deixa de usar", "2026-05-10", false],
    ["do mês aberto, segue usando", "2026-06-05", true],
  ])(
    "depois de cancelar uma venda %s a cópia dos dias anteriores no Início",
    async (_name, occurredOn, stillKept) => {
      const period = { from: "2026-05-01", to: "2026-05-31" };
      const readAt = "2026-06-11T15:00:00.000Z";
      const kept = () =>
        reusablePreviousWindow(
          null,
          ORGANIZATION.id,
          period,
          "2026-06-11",
          ORGANIZATION.timezone
        );
      rememberPreviousWindow(ORGANIZATION.id, previousDays(period, readAt));
      expect(kept()).not.toBeNull();
      getSale.mockResolvedValue({
        ...DETAIL,
        sale: { ...DETAIL.sale, sale: { ...DETAIL.sale.sale, occurredOn } },
      });
      renderPage();

      await confirmCancel();
      await waitFor(() => expect(getSale).toHaveBeenCalledTimes(2));

      expect(kept() !== null).toBe(stillKept);
    }
  );
});

/** The summary of the days before the open month, as the Início keeps it. */
function previousDays(
  period: { from: string; to: string },
  generatedAt: string
): StoredPeriodSummary {
  return {
    cards: {
      items: 3,
      marginPercent: "52.69",
      netSales: "130.00",
      operatingResult: "38.50",
      salesCount: 2,
      ticket: "65.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "60.00",
      commercialSurcharges: "5.00",
      contributionMargin: "68.50",
      discounts: "10.00",
      estimatedOperatingResult: "38.50",
      grossProfit: "70.00",
      grossSales: "150.00",
      linkedExpenses: "2.00",
      netSales: "130.00",
      operatingExpenses: "30.00",
      processingFees: "4.50",
      returns: "10.00",
    },
    daily: Array.from({ length: 31 }, (_, day) => ({
      date: `2026-05-${String(day + 1).padStart(2, "0")}`,
      netSales: "0.00",
      salesCount: 0,
    })),
    generatedAt,
    period,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 2,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 1,
      missing: [],
      operatingExpenses: 1,
      processingFeesUnknown: 0,
      salesCount: 2,
    },
  };
}
