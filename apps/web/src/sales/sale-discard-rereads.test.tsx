// @vitest-environment happy-dom
import type { SaleDetailReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSale = vi.fn();
const cancelSale = vi.fn();
const returnSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { get: vi.fn(), list: vi.fn() },
    sale: {
      cancel: (input: unknown) => cancelSale(input),
      get: (input: unknown) => getSale(input),
      getCustomerLink: vi.fn().mockResolvedValue({
        current: { customerId: null, version: 0 },
        history: [],
        saleId: "00000000-0000-4000-8000-000000000070",
      }),
      return: (input: unknown) => returnSale(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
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
const ACTIONS_MENU = { name: /^Ações/ };
const CANCEL_SALE = { name: "Cancelar venda" };
const REGISTER_RETURN = { name: "Registrar devolução" };
const RETURNED_FIELD = { name: `Devolver agora: ${ITEM_LABEL} (até 2)` };
const DISCARD_REQUEST = { name: "Descartar esta tentativa" };
const DISCARD_CONFIRM = { name: "Descartar tentativa" };
const RETRY = { name: "Tentar novamente" };
const LONG_JOURNEY = 20_000;
const LOAD_ERROR = "Não foi possível carregar a venda";
const READ_FAILED = "leitura falhou";
const NEW_PHRASE = "Depois de descartar, a venda aparece atualizada";
const RELOAD_ASK = /recarregue/i;
const DISCARDED = "Tentativa descartada.";
const CANCELLED_ROW = "Cancelada em";
const RETURNED_LINE = `${ITEM_LABEL}: 1 devolvida, nenhuma voltou ao estoque`;

const PIX = {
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
  position: 0,
  processingFee: {
    amount: null,
    fixedAmount: null,
    mode: "unknown",
    percentage: null,
  },
} as const;

const confirmed = (): SaleDetailReadModel => ({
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
        productLabel: ITEM_LABEL,
        quantity: 2,
        unitCost: null,
        variantId: "00000000-0000-4000-8000-000000000051",
      },
    ],
    payment: PIX,
    payments: [PIX],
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
});

const cancelledOnServer = (): SaleDetailReadModel => ({
  ...confirmed(),
  cancellation: {
    cancelledAt: "2026-06-10T13:00:00.000Z",
    cancelledBy: "user_1",
    commandId: "00000000-0000-4000-8000-000000000001",
    id: "00000000-0000-4000-8000-000000000088",
    reasonCode: "entry_error",
    reasonNote: null,
    saleId: SALE_ID,
  },
});

const returnedOnServer = (): SaleDetailReadModel => ({
  ...confirmed(),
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
      commandId: "00000000-0000-4000-8000-000000000002",
      id: "00000000-0000-4000-8000-000000000091",
      items: [{ position: 0, restockedQuantity: 0, returnedQuantity: 1 }],
      reasonCode: null,
      reasonNote: null,
      returnedAt: "2026-06-10T13:00:00.000Z",
      returnedBy: "user_1",
      saleId: SALE_ID,
    },
  ],
});

function renderPage() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  return render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

const pageText = () => document.body.textContent ?? "";

async function lockCancel() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", ACTIONS_MENU));
  await user.click(await screen.findByRole("menuitem", CANCEL_SALE));
  await user.click(
    await screen.findByRole("button", { name: "Revisar cancelamento" })
  );
  await user.click(
    await screen.findByRole("button", { name: "Confirmar cancelamento" })
  );
  return user;
}

async function lockReturn() {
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
  return user;
}

async function askToDiscard(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", DISCARD_REQUEST));
  await screen.findByText(NEW_PHRASE, { exact: false });
}

beforeEach(() => {
  getSale.mockReset();
  cancelSale.mockReset();
  returnSale.mockReset();
});

afterEach(cleanup);

const OPERATIONS = [
  {
    hides: () => expect(pageText()).not.toContain(CANCELLED_ROW),
    label: "cancelamento",
    lock: lockCancel,
    refuse: () => cancelSale.mockRejectedValue(new TypeError("network")),
    served: cancelledOnServer,
    shows: () => expect(pageText()).toContain(CANCELLED_ROW),
  },
  {
    hides: () => expect(pageText()).not.toContain(RETURNED_LINE),
    label: "devolução",
    lock: lockReturn,
    refuse: () => returnSale.mockRejectedValue(new TypeError("network")),
    served: returnedOnServer,
    shows: () => expect(pageText()).toContain(RETURNED_LINE),
  },
] as const;

describe.each(OPERATIONS)(
  "descartar a tentativa de $label sem confirmação",
  ({ hides, lock, refuse, served, shows }) => {
    it(
      "a pergunta diz que a venda aparece atualizada, e não pede que se recarregue",
      async () => {
        getSale.mockResolvedValue(confirmed());
        refuse();
        renderPage();
        const user = await lock();
        await askToDiscard(user);

        expect(pageText()).toContain(NEW_PHRASE);
        expect(pageText()).not.toMatch(RELOAD_ASK);
      },
      LONG_JOURNEY
    );

    it(
      "ao confirmar, a venda é lida de novo sem outro toque e a tela mostra o que o servidor devolveu",
      async () => {
        getSale.mockResolvedValueOnce(confirmed()).mockResolvedValue(served());
        refuse();
        renderPage();
        const user = await lock();
        await askToDiscard(user);
        hides();
        expect(getSale).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole("button", DISCARD_CONFIRM));

        await waitFor(() => expect(getSale).toHaveBeenCalledTimes(2));
        await waitFor(shows);
        expect(getSale).toHaveBeenLastCalledWith({
          organizationId: ORGANIZATION.id,
          saleId: SALE_ID,
        });
        expect(pageText()).toContain(DISCARDED);
        expect(pageText()).not.toContain(LOAD_ERROR);
      },
      LONG_JOURNEY
    );

    it(
      "se essa leitura falhar, a tela mostra o erro com o botão de tentar de novo, e ele lê outra vez",
      async () => {
        getSale
          .mockResolvedValueOnce(confirmed())
          .mockRejectedValueOnce(new Error(READ_FAILED))
          .mockResolvedValue(served());
        refuse();
        renderPage();
        const user = await lock();
        await askToDiscard(user);

        await user.click(screen.getByRole("button", DISCARD_CONFIRM));

        await waitFor(() => expect(getSale).toHaveBeenCalledTimes(2));
        await screen.findByText(LOAD_ERROR, { exact: false });
        await user.click(await screen.findByRole("button", RETRY));

        await waitFor(() => expect(getSale).toHaveBeenCalledTimes(3));
        await waitFor(shows);
        expect(pageText()).not.toContain(LOAD_ERROR);
      },
      LONG_JOURNEY
    );
  }
);
