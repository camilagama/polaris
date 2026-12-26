// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
  SaleDetailReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSale = vi.fn();
const returnSale = vi.fn();
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();
const assignCustomer = vi.fn();
const reassignCustomer = vi.fn();
const unassignCustomer = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      assignCustomer: (input: unknown) => assignCustomer(input),
      get: () => getSale(),
      getCustomerLink: () => getCustomerLink(),
      reassignCustomer: (input: unknown) => reassignCustomer(input),
      return: () => returnSale(),
      unassignCustomer: (input: unknown) => unassignCustomer(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleDetailPage } from "./sale-detail-page";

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
const ANA = "a0000000-0000-4000-8000-000000000001";
const BRUNO = "b0000000-0000-4000-8000-000000000002";
const CARLA = "c0000000-0000-4000-8000-000000000003";
const NAMES: Record<string, string> = {
  [ANA]: "Ana",
  [BRUNO]: "Bruno",
  [CARLA]: "Carla",
};
const ASSOCIATE = "Associar cliente";
const SWITCH = "Trocar cliente";
const REMOVE = "Remover cliente";
const CURRENT_PREFIX = "Cliente atual:";
const RETURNED_FIELD = { name: "Devolver agora: Camiseta (até 2)" };
const ANA_OPTION = /^Ana /;
const BRUNO_OPTION = /^Bruno /;
const ACTIONS_MENU = /^Ações/;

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
      subtotal: "100.00",
      surchargeTotal: "0.00",
      totalDue: "100.00",
    },
  },
};
const ONE_RETURNED: SaleDetailReadModel = {
  ...DETAIL,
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

function customer(id: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name: NAMES[id] ?? id,
    notes: null,
    organizationId: ORGANIZATION.id,
    phone: "+55 11 99999-0000",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

function link(
  customerId: string | null,
  version: number
): SaleCustomerLinkReadModel {
  return { current: { customerId, version }, history: [], saleId: SALE_ID };
}

/** A read the test answers when it wants to. */
function heldLink() {
  let resolve: (value: SaleCustomerLinkReadModel) => void = () => undefined;
  const promise = new Promise<SaleCustomerLinkReadModel>((done) => {
    resolve = done;
  });
  return {
    answer: (value: SaleCustomerLinkReadModel) =>
      act(async () => {
        resolve(value);
        await promise;
      }),
    promise,
  };
}

async function chooseInMenu(name: string) {
  await userEvent.click(
    await screen.findByRole("button", { name: ACTIONS_MENU })
  );
  await userEvent.click(await screen.findByRole("menuitem", { name }));
}

/** A return changes the sale, so the page reads the link of the customer again. */
async function registerReturn() {
  await chooseInMenu("Registrar devolução");
  fireEvent.change(await screen.findByRole("textbox", RETURNED_FIELD), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar devolução" }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Confirmar devolução" })
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function openChoiceAndPickAna(name: string) {
  await chooseInMenu(name);
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(
    await within(dialog).findByRole("combobox", { name: "Cliente" })
  );
  await userEvent.click(
    await screen.findByRole("option", { name: ANA_OPTION })
  );
  return dialog;
}

const title = (dialog: HTMLElement) =>
  within(dialog).getByRole("heading").textContent;

const field = (dialog: HTMLElement) =>
  within(dialog).getByRole<HTMLInputElement>("combobox", { name: "Cliente" });

/** The text of the "Cliente atual" line of the dialog, or null when the dialog has no such line. */
function currentLine(dialog: HTMLElement): string | null {
  const prefix = within(dialog).queryByText(CURRENT_PREFIX);
  return prefix?.parentElement?.textContent ?? null;
}

function renderPage() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  for (const mock of [
    getSale,
    returnSale,
    getCustomerLink,
    getCustomer,
    listCustomers,
    assignCustomer,
    reassignCustomer,
    unassignCustomer,
  ]) {
    mock.mockReset();
  }
  getSale.mockResolvedValueOnce(DETAIL).mockResolvedValue(ONE_RETURNED);
  returnSale.mockResolvedValue({
    lines: [{ position: 0, restockedQuantity: 1, returnedQuantity: 1 }],
    replayed: false,
  });
  listCustomers.mockResolvedValue({
    customers: [customer(ANA), customer(BRUNO), customer(CARLA)],
  });
  getCustomer.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(customer(id))
  );
});

afterEach(cleanup);

describe("venda relida com o diálogo aberto depois de um salvamento", () => {
  it("outra pessoa pôs um cliente: diz Trocar cliente e nomeia o atual antes do primeiro toque", async () => {
    const reread = heldLink();
    getCustomerLink
      .mockResolvedValueOnce(link(BRUNO, 1))
      .mockReturnValue(reread.promise);
    unassignCustomer.mockResolvedValue({ changed: true, link: link(null, 2) });
    renderPage();
    await chooseInMenu(REMOVE);
    await userEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: REMOVE,
      })
    );
    await screen.findByText("Cliente removido da venda.");
    await registerReturn();
    const dialog = await openChoiceAndPickAna(ASSOCIATE);
    const submit = within(dialog).getByRole("button", { name: ASSOCIATE });
    submit.focus();

    await reread.answer(link(CARLA, 3));

    expect(title(dialog)).toBe(SWITCH);
    expect(currentLine(dialog)).toBe(`${CURRENT_PREFIX} Carla`);
    expect(submit.textContent).toBe(SWITCH);
    expect(submit.getAttribute("aria-disabled")).toBeNull();
    expect(field(dialog).value).toBe("Ana");
    expect(document.activeElement).toBe(submit);
    expect(within(dialog).queryByRole("alert")).toBeNull();

    reassignCustomer.mockResolvedValue({ changed: true, link: link(ANA, 4) });
    await userEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(assignCustomer).not.toHaveBeenCalled();
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
    expect(reassignCustomer).toHaveBeenCalledWith({
      customerId: ANA,
      expectedVersion: 3,
      organizationId: ORGANIZATION.id,
      saleId: SALE_ID,
    });
  });

  it("outra pessoa tirou o cliente: volta a Associar cliente antes do primeiro toque", async () => {
    const reread = heldLink();
    getCustomerLink
      .mockResolvedValueOnce(link(null, 0))
      .mockReturnValue(reread.promise);
    assignCustomer.mockResolvedValue({ changed: true, link: link(BRUNO, 1) });
    renderPage();
    await chooseInMenu(ASSOCIATE);
    const first = await screen.findByRole("dialog");
    await userEvent.click(
      await within(first).findByRole("combobox", { name: "Cliente" })
    );
    await userEvent.click(
      await screen.findByRole("option", { name: BRUNO_OPTION })
    );
    await userEvent.click(
      within(first).getByRole("button", { name: ASSOCIATE })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await registerReturn();
    const dialog = await openChoiceAndPickAna(SWITCH);
    field(dialog).focus();

    await reread.answer(link(null, 2));

    expect(title(dialog)).toBe(ASSOCIATE);
    expect(currentLine(dialog)).toBeNull();
    expect(field(dialog).value).toBe("Ana");
    expect(document.activeElement).toBe(field(dialog));
    assignCustomer.mockResolvedValue({ changed: true, link: link(ANA, 3) });
    await userEvent.click(
      within(dialog).getByRole("button", { name: ASSOCIATE })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reassignCustomer).not.toHaveBeenCalled();
    expect(assignCustomer).toHaveBeenLastCalledWith({
      customerId: ANA,
      expectedVersion: 2,
      organizationId: ORGANIZATION.id,
      saleId: SALE_ID,
    });
  });

  it("o próprio salvamento fecha o diálogo com as palavras que enviou", async () => {
    getCustomerLink.mockResolvedValue(link(null, 0));
    let save: (value: unknown) => void = () => undefined;
    assignCustomer.mockReturnValue(
      new Promise((done) => {
        save = done;
      })
    );
    renderPage();
    const dialog = await openChoiceAndPickAna(ASSOCIATE);
    // happy-dom has no animations: an unfinished one keeps the dialog drawn while it "fades"
    Object.defineProperty(dialog, "getAnimations", {
      configurable: true,
      value: () => [
        {
          finished: new Promise(() => undefined),
          pending: false,
          playState: "running",
        },
      ],
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: ASSOCIATE })
    );

    await act(async () => save({ changed: true, link: link(ANA, 1) }));

    await screen.findByText("Cliente associado à venda.");
    expect(dialog.isConnected).toBe(true);
    expect(title(dialog)).toBe(ASSOCIATE);
    expect(currentLine(dialog)).toBeNull();
  });
});
