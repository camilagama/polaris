// @vitest-environment happy-dom
import type { SaleDetailReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleDetailPage } from "./sale-detail-page";

const getSale = vi.fn();
const returnSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { get: vi.fn(), list: vi.fn() },
    sale: {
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

const DETAIL: SaleDetailReadModel = {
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
        chargedUnitPrice: "50.00",
        listedUnitPrice: "50.00",
        position: 0,
        productId: "00000000-0000-4000-8000-000000000050",
        productLabel: "Camiseta",
        quantity: 2,
        unitCost: null,
        variantId: "00000000-0000-4000-8000-000000000051",
      },
    ],
    payment: {
      amount: "100.00",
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
      subtotal: "100.00",
      surchargeTotal: "0.00",
      totalDue: "100.00",
    },
  },
};
const RETURN_RESULT = {
  lines: [{ position: 0, restockedQuantity: 1, returnedQuantity: 1 }],
  replayed: false,
};

const NOTICE_START = /^Devolução registrada/;
const ACTIONS_MENU = { name: /^Ações/ };
const REGISTER_RETURN = { name: "Registrar devolução" };
const RETURNED_FIELD = { name: "Devolver agora: Camiseta (até 2)" };

function renderPage() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

async function openReturn() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", ACTIONS_MENU));
  await user.click(await screen.findByRole("menuitem", REGISTER_RETURN));
  await screen.findByRole("dialog");
  return user;
}

async function sendReturn() {
  fireEvent.change(await screen.findByRole("textbox", RETURNED_FIELD), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar devolução" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Confirmar devolução" })
  );
  await waitFor(() => expect(returnSale).toHaveBeenCalled());
}

beforeEach(() => {
  getSale.mockReset().mockResolvedValue(DETAIL);
  returnSale.mockReset();
});

afterEach(cleanup);

describe("o foco no Detalhe da venda", () => {
  it("depois de um resultado, fechar outro diálogo devolve o foco ao botão Ações", async () => {
    returnSale.mockResolvedValue(RETURN_RESULT);
    renderPage();
    await openReturn();
    await sendReturn();
    await waitFor(() =>
      expect(document.activeElement?.textContent).toMatch(NOTICE_START)
    );

    const user = await openReturn();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", ACTIONS_MENU)
      )
    );
  });

  it("numa recusa que mantém o diálogo aberto, o foco não sai dele para o aviso", async () => {
    returnSale.mockRejectedValue(
      Object.assign(new Error("recusa"), {
        code: "CONFLICT",
        data: { reason: "sale_return_exceeds_available" },
      })
    );
    renderPage();
    await openReturn();
    const dialog = screen.getByRole("dialog");
    const left: Element[] = [];
    const watch = (event: FocusEvent) => {
      const target = event.target as Element;
      if (!dialog.contains(target)) {
        left.push(target);
      }
    };
    document.addEventListener("focusin", watch);

    await sendReturn();
    await waitFor(() => expect(getSale).toHaveBeenCalledTimes(2));
    await screen.findAllByText("Recarregamos os dados", { exact: false });
    document.removeEventListener("focusin", watch);

    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(left.map((element) => element.textContent)).toEqual([]);
  });
});
