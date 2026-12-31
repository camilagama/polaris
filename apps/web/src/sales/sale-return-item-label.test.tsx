// @vitest-environment happy-dom
import type { SaleDetailReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSale = vi.fn();
const returnSale = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: { get: vi.fn(), list: vi.fn() },
    sale: {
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

// the whole page and its dialog mount here: on a busy machine a case takes more than the default
vi.setConfig({ testTimeout: 30_000 });

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleDetailPage } from "./sale-detail-page";

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const REGISTER_RETURN = { name: "Registrar devolução" };
const STORED_LABELS = ["Camiseta — Azul / M", "Vela aromática", "Boné · Preto"];
const RETURNED_FIELDS = /^Devolver agora/;
const UNIT_BUTTONS = /uma unidade em/;
const ACTIONS_MENU = /^Ações/;
const SHOWN_LABELS = ["Camiseta · Azul / M", "Vela aromática", "Boné · Preto"];

const noFee = {
  amount: "0.00",
  fixedAmount: null,
  mode: "not_applicable",
  percentage: null,
} as const;

const payment = {
  amount: "150.00",
  anticipationFee: noFee,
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

const DETAIL: SaleDetailReadModel = {
  cancellation: null,
  customer: { customerId: null, version: 0 },
  returnSummary: STORED_LABELS.map((_, position) => ({
    availableToReturn: 2,
    position,
    restockedQuantity: 0,
    returnedQuantity: 0,
    sold: 2,
  })),
  returns: [],
  sale: {
    adjustments: [],
    items: STORED_LABELS.map((productLabel, position) => ({
      chargedUnitPrice: "25.00",
      listedUnitPrice: "25.00",
      position,
      productId: `00000000-0000-4000-8000-00000000005${position}`,
      productLabel,
      quantity: 2,
      unitCost: null,
      variantId: `00000000-0000-4000-8000-00000000006${position}`,
    })),
    payment,
    payments: [payment],
    sale: {
      commandId: "00000000-0000-4000-8000-000000000080",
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
      subtotal: "150.00",
      surchargeTotal: "0.00",
      totalDue: "150.00",
    },
  },
};

async function openReturnDialog() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: ACTIONS_MENU }));
  await user.click(await screen.findByRole("menuitem", REGISTER_RETURN));
  const dialog = await screen.findByRole("dialog", REGISTER_RETURN);
  return { dialog, user };
}

const labelsOf = (elements: HTMLElement[]) =>
  elements.map((element) => element.getAttribute("aria-label"));

beforeEach(() => {
  getSale.mockReset().mockResolvedValue(DETAIL);
  returnSale.mockReset().mockResolvedValue({
    lines: [{ restockedQuantity: 1, returnedQuantity: 1 }],
    replayed: false,
  });
});

afterEach(cleanup);

describe("o nome do item em Registrar devolução", () => {
  it("o passo 1 escreve o item com · na linha, nos campos e nos botões − e +", async () => {
    const { dialog } = await openReturnDialog();

    const names = screen
      .getAllByRole("listitem")
      .map((item) => item.querySelector("p")?.textContent);
    expect(names).toEqual(SHOWN_LABELS);
    expect(labelsOf(screen.getAllByRole("textbox"))).toEqual(
      SHOWN_LABELS.flatMap((label) => [
        `Devolver agora: ${label} (até 2)`,
        `Volta ao estoque: ${label}`,
      ])
    );
    expect(
      labelsOf(screen.getAllByRole("button", { name: UNIT_BUTTONS }))
    ).toEqual(
      SHOWN_LABELS.flatMap((label) =>
        ["Devolver agora", "Volta ao estoque"].flatMap((field) => [
          `Menos uma unidade em ${field}: ${label}`,
          `Mais uma unidade em ${field}: ${label}`,
        ])
      )
    );
    expect(dialog.innerHTML).not.toContain("Camiseta —");
  });

  it("o passo 2 lista o item com ·, sem travessão entre produto e variante", async () => {
    const { dialog, user } = await openReturnDialog();
    for (const field of screen.getAllByRole("textbox", {
      name: RETURNED_FIELDS,
    })) {
      fireEvent.change(field, { target: { value: "1" } });
    }

    await user.click(screen.getByRole("button", { name: "Revisar devolução" }));

    for (const label of SHOWN_LABELS) {
      expect(dialog.textContent).toContain(`${label}: 1\u00a0devolvida`);
    }
    expect(dialog.innerHTML).not.toContain("Camiseta —");
  });

  it("o pedido enviado não leva o nome convertido nem muda de forma", async () => {
    const { dialog, user } = await openReturnDialog();
    const [shirt] = screen.getAllByRole("textbox", { name: RETURNED_FIELDS });
    if (!shirt) {
      throw new Error("the dialog has no quantity field");
    }
    await user.type(shirt, "1");
    await user.click(screen.getByRole("button", { name: "Revisar devolução" }));
    const review = dialog.textContent;

    await user.click(
      screen.getByRole("button", { name: "Confirmar devolução" })
    );

    expect(returnSale.mock.calls).toEqual([
      [
        {
          commandId: expect.any(String),
          commandVersion: 1,
          items: [{ position: 0, restockedQuantity: 1, returnedQuantity: 1 }],
          organizationId: ORGANIZATION.id,
          reasonCode: null,
          reasonNote: null,
          saleId: SALE_ID,
        },
      ],
    ]);
    // the request is checked first: on a screen that shows the stored text, only this line fails
    expect(review).toContain("Camiseta · Azul / M: 1\u00a0devolvida");
  });
});
