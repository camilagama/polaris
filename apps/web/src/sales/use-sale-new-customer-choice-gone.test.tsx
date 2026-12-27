// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleDetailReadModel,
} from "@polaris/contracts";
import {
  act,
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

// After a cancellation the link of the customer is read again with the old one still on the page. If that read fails,
// the choice of customer closes under the open form of a new one.

const api = vi.hoisted(() => ({
  cancel: vi.fn(),
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  getCustomer: vi.fn(),
  getCustomerLink: vi.fn(),
  getSale: vi.fn(),
  list: vi.fn(),
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      create: api.create,
      findPossibleDuplicates: api.findPossibleDuplicates,
      get: api.getCustomer,
      list: api.list,
    },
    sale: {
      cancel: api.cancel,
      get: api.getSale,
      getCustomerLink: api.getCustomerLink,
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

type User = ReturnType<typeof userEvent.setup>;

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const SWITCH = "Trocar cliente";
const NEW = "Novo cliente";
const ACTIONS = /^Ações/;
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const SIMILAR = { name: "Já existe cliente parecido" };
const CHECK_FAILED =
  "Não foi possível verificar possíveis clientes repetidos. Tente novamente antes de salvar.";

function customer(id: string, name: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name,
    notes: null,
    organizationId: ORGANIZATION.id,
    phone: "11900001234",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const BRUNO = customer("00000000-0000-4000-8000-000000000080", "Bruno");
const BIA = customer("00000000-0000-4000-8000-000000000081", "Bia Souza");

const LINK = {
  current: { customerId: BRUNO.id, version: 1 },
  history: [],
  saleId: SALE_ID,
};

const DETAIL: SaleDetailReadModel = {
  cancellation: null,
  customer: { customerId: BRUNO.id, version: 1 },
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

function held() {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

async function openSwitch(user: User) {
  await user.click(await screen.findByRole("button", { name: ACTIONS }));
  await user.click(await screen.findByRole("menuitem", { name: SWITCH }));
  const dialog = await screen.findByRole("dialog", { name: SWITCH });
  await within(dialog).findByRole("button", { name: NEW });
  return dialog;
}

async function openForm(user: User, dialog: HTMLElement) {
  await user.click(within(dialog).getByRole("button", { name: NEW }));
  return screen.findByRole("dialog", { name: NEW });
}

const field = (form: HTMLElement, label: RegExp) =>
  within(form).getByLabelText<HTMLInputElement>(label);

async function fillAndSubmit(user: User, form: HTMLElement) {
  await user.type(field(form, NAME_LABEL), BIA.name);
  await user.type(field(form, PHONE_LABEL), "11900001234");
  await user.click(
    within(form).getByRole("button", { name: "Cadastrar cliente" })
  );
}

async function settle(answer: () => void) {
  await act(async () => {
    answer();
    await Promise.resolve();
  });
}

/** Cancels the sale and opens the form of a new customer while the link is still being read again. */
async function formOpenDuringTheReread() {
  const reread = held();
  api.getCustomerLink
    .mockResolvedValueOnce(LINK)
    .mockReturnValueOnce(reread.promise)
    .mockResolvedValue(LINK);
  api.getSale.mockResolvedValueOnce(DETAIL).mockResolvedValue(CANCELLED);
  const user = userEvent.setup();
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SaleDetailPage />
    </StaticOrganizationProvider>
  );
  await user.click(await screen.findByRole("button", { name: ACTIONS }));
  await user.click(
    await screen.findByRole("menuitem", { name: "Cancelar venda" })
  );
  await user.click(
    await screen.findByRole("button", { name: "Revisar cancelamento" })
  );
  await user.click(
    await screen.findByRole("button", { name: "Confirmar cancelamento" })
  );
  await waitFor(() => expect(api.getCustomerLink).toHaveBeenCalledTimes(2));
  const form = await openForm(user, await openSwitch(user));

  const rereadFails = async () => {
    await settle(() => reread.reject(new TypeError("Failed to fetch")));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };
  /** "Tentar novamente" of the line of the customer, then "Trocar cliente" again. */
  const nextChoice = async () => {
    await user.click(
      await screen.findByRole("button", { name: "Tentar novamente" })
    );
    return openSwitch(user);
  };
  return { form, nextChoice, rereadFails, user };
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.cancel.mockResolvedValue({
    replayed: false,
    restocked: [{ position: 0, quantity: 1 }],
  });
  api.getCustomer.mockResolvedValue(BRUNO);
  api.list.mockResolvedValue({ customers: [BRUNO, BIA] });
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.create.mockResolvedValue(BIA);
});

afterEach(cleanup);

describe("a choice of customer that closes by itself with the form open", () => {
  it("does not bring the form back by itself in the next choice", async () => {
    const { nextChoice, rereadFails } = await formOpenDuringTheReread();
    await rereadFails();

    await nextChoice();

    expect(screen.queryByRole("dialog", { name: NEW })).toBeNull();
  });

  it("does not show later the similar customers of a check that ended after it", async () => {
    const check = held();
    api.findPossibleDuplicates.mockReturnValue(check.promise);
    const { form, nextChoice, rereadFails, user } =
      await formOpenDuringTheReread();
    await fillAndSubmit(user, form);
    await rereadFails();
    await settle(() =>
      check.resolve({ matches: [{ customer: BIA, matchedBy: ["phone"] }] })
    );

    const again = await openForm(user, await nextChoice());

    expect(field(again, NAME_LABEL).value).toBe(BIA.name);
    expect(within(again).queryByRole("heading", SIMILAR)).toBeNull();
  });

  it("does not show later the failure of a check that ended after it", async () => {
    const check = held();
    api.findPossibleDuplicates.mockReturnValue(check.promise);
    const { form, nextChoice, rereadFails, user } =
      await formOpenDuringTheReread();
    await fillAndSubmit(user, form);
    await rereadFails();
    await settle(() => check.reject(new TypeError("Failed to fetch")));

    const again = await openForm(user, await nextChoice());

    expect(field(again, NAME_LABEL).value).toBe(BIA.name);
    expect(within(again).queryByText(CHECK_FAILED)).toBeNull();
  });

  it("keeps on Esc what is typed after a save that ended after it", async () => {
    const save = held();
    api.create.mockReturnValue(save.promise);
    const { form, nextChoice, rereadFails, user } =
      await formOpenDuringTheReread();
    await fillAndSubmit(user, form);
    await waitFor(() => expect(api.create).toHaveBeenCalled());
    await rereadFails();
    await settle(() => save.resolve(BIA));
    const dialog = await nextChoice();
    const next = await openForm(user, dialog);
    await user.clear(field(next, NAME_LABEL));
    await user.type(field(next, NAME_LABEL), "Zeca");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: NEW })).toBeNull()
    );

    const again = await openForm(user, dialog);

    expect(field(again, NAME_LABEL).value).toBe("Zeca");
  });
});
