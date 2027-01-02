// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
  SaleDetailReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { settleLateRead } from "../lib/late-read-test-support";

const BRUNO_OPTION = /^Bruno /;
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const assignCustomer = vi.fn();
const reassignCustomer = vi.fn();
const unassignCustomer = vi.fn();
const listCustomers = vi.fn();
const getSale = vi.fn();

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
      reassignCustomer: (input: unknown) => reassignCustomer(input),
      unassignCustomer: (input: unknown) => unassignCustomer(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";
import { SaleDetailPage } from "./sale-detail-page";

const ORGANIZATION = {
  id: "org_1",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const ITEM_LABEL = "Camiseta · Azul / M";

/** The label is drawn in two elements (the variant is a box of its own): the match is the whole text of one element. */
const itemName = (_: string, node: Element | null) =>
  node?.textContent === ITEM_LABEL;
const ANA = "a0000000-0000-4000-8000-000000000001";
const BRUNO = "b0000000-0000-4000-8000-000000000002";
const RETRY = { name: "Tentar novamente" };
const LIST_BOX = { name: "Lista de clientes" };
const CUSTOMER_BOX = { name: "Cliente da venda" };

const NO_CUSTOMER_LINK: SaleCustomerLinkReadModel = {
  current: { customerId: null, version: 0 },
  history: [],
  saleId: SALE_ID,
};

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
    phone: "+55 11 99999-0000",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const CUSTOMERS = {
  customers: [customer(ANA, "Ana"), customer(BRUNO, "Bruno")],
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

interface Held<T> {
  reject: (reason: unknown) => void;
  resolve: (value: T) => void;
}

function hold<T>(mock: ReturnType<typeof vi.fn>): Held<T> {
  let held: Held<T> | undefined;
  mock.mockImplementationOnce(
    () =>
      new Promise<T>((resolve, reject) => {
        held = { reject, resolve };
      })
  );
  return {
    reject: (reason) => held?.reject(reason),
    resolve: (value) => held?.resolve(value),
  };
}

function holdFocus(control: HTMLElement) {
  act(() => {
    control.focus();
  });
  fireEvent.focus(control);
  expect(document.activeElement).toBe(control);
}

function organization(children: ReactNode) {
  return (
    <StaticOrganizationProvider organization={ORGANIZATION}>
      {children}
      <button type="button">Outro controle</button>
    </StaticOrganizationProvider>
  );
}

function renderPanel() {
  return render(
    organization(
      <SaleCustomerPanel
        headingLevel={2}
        organizationId={ORGANIZATION.id}
        saleId={SALE_ID}
      />
    )
  );
}

function renderDetail() {
  window.history.replaceState(null, "", `/sales/detail?saleId=${SALE_ID}`);
  return render(organization(<SaleDetailPage />));
}

function expectNoWrites() {
  expect(assignCustomer).not.toHaveBeenCalled();
  expect(reassignCustomer).not.toHaveBeenCalled();
  expect(unassignCustomer).not.toHaveBeenCalled();
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    assignCustomer,
    reassignCustomer,
    unassignCustomer,
    listCustomers,
    getSale,
  ]) {
    mock.mockReset();
  }
  getCustomerLink.mockResolvedValue(NO_CUSTOMER_LINK);
  getCustomer.mockResolvedValue(customer(ANA, "Ana"));
  getSale.mockResolvedValue(detail);
  listCustomers.mockResolvedValue(CUSTOMERS);
});

afterEach(cleanup);

async function openPickerInError() {
  listCustomers.mockReset();
  listCustomers.mockRejectedValueOnce(new Error("rede"));
  renderPanel();
  await userEvent.click(
    await screen.findByRole("button", { name: "Associar cliente" })
  );
  const dialog = await screen.findByRole("dialog");
  const retry = await within(dialog).findByRole("button", RETRY);
  return { dialog, retry };
}

describe("a lista de clientes do diálogo que falhou", () => {
  it("ganha Tentar novamente, o toque lê de novo, o foco fica no diálogo e com a resposta dá para escolher", async () => {
    const { dialog, retry } = await openPickerInError();
    const alert = within(dialog).getByRole("alert");
    expect(alert.textContent).toContain(
      "Não foi possível carregar os clientes."
    );
    expect(alert.textContent).not.toContain("Tente novamente.");
    const read = hold<typeof CUSTOMERS>(listCustomers);
    holdFocus(retry);

    fireEvent.click(retry);
    await within(dialog).findByText("Carregando clientes…");

    expect(within(dialog).queryByRole("button", RETRY)).toBeNull();
    const box = within(dialog).getByRole("group", LIST_BOX);
    expect(box.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(box);
    expect(listCustomers).toHaveBeenCalledTimes(2);

    await settleLateRead(() => read.resolve(CUSTOMERS));
    await userEvent.click(
      await within(dialog).findByRole("combobox", { name: "Cliente" })
    );
    await userEvent.click(
      await screen.findByRole("option", { name: BRUNO_OPTION })
    );
    expect(dialog.contains(document.activeElement)).toBe(true);
    expectNoWrites();
  });

  it("na segunda falha o aviso volta com o botão, e o foco segue na caixa até o próximo toque", async () => {
    const { dialog, retry } = await openPickerInError();
    const failing = hold<typeof CUSTOMERS>(listCustomers);
    holdFocus(retry);
    fireEvent.click(retry);
    await within(dialog).findByText("Carregando clientes…");
    const box = within(dialog).getByRole("group", LIST_BOX);
    expect(document.activeElement).toBe(box);

    await settleLateRead(() => failing.reject(new Error("rede")));
    const again = await within(dialog).findByRole("button", RETRY);
    expect(document.activeElement).toBe(box);

    const last = hold<typeof CUSTOMERS>(listCustomers);
    holdFocus(again);
    fireEvent.click(again);
    await within(dialog).findByText("Carregando clientes…");
    expect(document.activeElement).toBe(box);
    await settleLateRead(() => last.resolve(CUSTOMERS));
    await within(dialog).findByRole("combobox", { name: "Cliente" });
    expect(document.activeElement).toBe(box);
    expect(listCustomers).toHaveBeenCalledTimes(3);
  });

  it("fechar o diálogo no meio da leitura não muda o que o próximo a abrir mostra nem onde fica o foco", async () => {
    const { dialog, retry } = await openPickerInError();
    const abandoned = hold<typeof CUSTOMERS>(listCustomers);
    holdFocus(retry);
    fireEvent.click(retry);
    await within(dialog).findByText("Carregando clientes…");

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancelar" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    listCustomers.mockRejectedValueOnce(new Error("rede"));
    await userEvent.click(
      await screen.findByRole("button", { name: "Associar cliente" })
    );
    const reopened = await screen.findByRole("dialog");
    await within(reopened).findByRole("button", RETRY);
    expect(within(reopened).queryByRole("combobox")).toBeNull();

    await settleLateRead(() => abandoned.resolve(CUSTOMERS));
    expect(within(reopened).getByRole("button", RETRY)).toBeTruthy();
    expect(within(reopened).queryByRole("combobox")).toBeNull();
    expect(document.activeElement).not.toBe(
      within(reopened).getByRole("group", LIST_BOX)
    );
    expectNoWrites();
  });

  it("não mexe no foco de quem foi a outro controle do diálogo antes de o aviso sair", async () => {
    const { dialog, retry } = await openPickerInError();
    const read = hold<typeof CUSTOMERS>(listCustomers);
    holdFocus(retry);
    const cancel = within(dialog).getByRole("button", { name: "Cancelar" });
    act(() => {
      cancel.focus();
    });
    fireEvent.blur(retry);

    fireEvent.click(retry);
    await within(dialog).findByText("Carregando clientes…");
    expect(document.activeElement).toBe(cancel);

    await settleLateRead(() => read.resolve(CUSTOMERS));
    await within(dialog).findByRole("combobox", { name: "Cliente" });
    expect(document.activeElement).toBe(cancel);
  });

  it("a abertura que falha não leva o foco à caixa sozinha", async () => {
    const { dialog } = await openPickerInError();
    expect(document.activeElement).not.toBe(
      within(dialog).getByRole("group", LIST_BOX)
    );
  });
});

describe("o painel do cliente da venda cuja leitura falhou", () => {
  it("o toque em Tentar novamente leva o foco à linha do nome, que fica lá quando o cliente chega", async () => {
    getCustomerLink.mockReset();
    getCustomerLink.mockRejectedValueOnce(new Error("rede"));
    renderPanel();
    const retry = await screen.findByRole("button", RETRY);
    const read = hold<SaleCustomerLinkReadModel>(getCustomerLink);
    holdFocus(retry);

    fireEvent.click(retry);
    await screen.findByText("Carregando…");

    expect(screen.queryByRole("button", RETRY)).toBeNull();
    const nameLine = screen.getByText("Carregando…").closest("dd");
    expect(nameLine?.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(nameLine);

    await settleLateRead(() => read.resolve(NO_CUSTOMER_LINK));
    await screen.findByText("Sem cliente");
    expect(document.activeElement).toBe(nameLine);
    expectNoWrites();
  });

  it("na segunda falha o aviso volta e o foco que estava na linha do nome fica no painel, não no corpo", async () => {
    getCustomerLink.mockReset();
    getCustomerLink.mockRejectedValueOnce(new Error("rede"));
    renderPanel();
    const retry = await screen.findByRole("button", RETRY);
    const read = hold<SaleCustomerLinkReadModel>(getCustomerLink);
    holdFocus(retry);

    fireEvent.click(retry);
    await screen.findByText("Carregando…");
    const nameLine = screen.getByText("Carregando…").closest("dd");
    expect(document.activeElement).toBe(nameLine);

    await settleLateRead(() => read.reject(new Error("rede")));
    const again = await screen.findByRole("button", RETRY);
    expect(nameLine?.isConnected).toBe(false);
    expect(document.activeElement).not.toBe(document.body);
    const box = document.activeElement;
    expect(box?.getAttribute("tabindex")).toBe("-1");
    expect(box?.contains(again)).toBe(true);
    expectNoWrites();
  });

  it("na segunda falha o foco está no grupo Cliente da venda, o único do painel", async () => {
    getCustomerLink.mockReset();
    getCustomerLink.mockRejectedValueOnce(new Error("rede"));
    renderPanel();
    const retry = await screen.findByRole("button", RETRY);
    const read = hold<SaleCustomerLinkReadModel>(getCustomerLink);
    holdFocus(retry);

    fireEvent.click(retry);
    await screen.findByText("Carregando…");
    const loading = screen.getByRole("group", CUSTOMER_BOX);
    expect(screen.getAllByRole("group", CUSTOMER_BOX)).toHaveLength(1);

    await settleLateRead(() => read.reject(new Error("rede")));
    await screen.findByRole("button", RETRY);
    const failed = screen.getByRole("group", CUSTOMER_BOX);
    expect(screen.getAllByRole("group", CUSTOMER_BOX)).toHaveLength(1);
    expect(document.activeElement).toBe(failed);
    expect(failed).toBe(loading);
  });

  it("o grupo tem o mesmo nome com o cliente lido, e um só por painel", async () => {
    getCustomerLink.mockResolvedValue({
      ...NO_CUSTOMER_LINK,
      current: { customerId: ANA, version: 1 },
    });
    renderPanel();
    await screen.findByText("Ana");
    const group = screen.getByRole("group", CUSTOMER_BOX);
    expect(screen.getAllByRole("group", CUSTOMER_BOX)).toHaveLength(1);
    expect(group.textContent).toContain("Ana");
  });

  it("não mexe no foco de quem foi a outro controle antes de o aviso sair", async () => {
    getCustomerLink.mockReset();
    getCustomerLink.mockRejectedValueOnce(new Error("rede"));
    renderPanel();
    const retry = await screen.findByRole("button", RETRY);
    const read = hold<SaleCustomerLinkReadModel>(getCustomerLink);
    holdFocus(retry);
    const other = screen.getByRole("button", { name: "Outro controle" });
    act(() => {
      other.focus();
    });
    fireEvent.blur(retry);

    fireEvent.click(retry);
    await screen.findByText("Carregando…");
    expect(document.activeElement).toBe(other);
    await settleLateRead(() => read.resolve(NO_CUSTOMER_LINK));
    await screen.findByText("Sem cliente");
    expect(document.activeElement).toBe(other);
    expectNoWrites();
  });

  it("a falha na abertura não leva o foco à linha do nome sozinha", async () => {
    getCustomerLink.mockReset();
    getCustomerLink.mockRejectedValueOnce(new Error("rede"));
    renderPanel();
    await screen.findByRole("button", RETRY);
    await settleLateRead();
    expect(document.activeElement).toBe(document.body);
    expect(getCustomerLink).toHaveBeenCalledTimes(1);
  });
});

describe("a linha do cliente no detalhe da venda cuja leitura falhou", () => {
  it("o toque em Tentar novamente leva o foco à linha do nome, que fica lá quando o cliente chega", async () => {
    getCustomerLink.mockReset();
    getCustomerLink.mockRejectedValueOnce(new Error("rede"));
    const { container } = renderDetail();
    await screen.findByText(itemName);
    const retry = await screen.findByRole("button", RETRY);
    const read = hold<SaleCustomerLinkReadModel>(getCustomerLink);
    holdFocus(retry);

    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole("button", RETRY)).toBeNull());

    const nameLine = container.querySelector("[data-sale-customer-name]");
    expect(nameLine?.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(nameLine);

    await settleLateRead(() => read.resolve(NO_CUSTOMER_LINK));
    await waitFor(() => expect(nameLine?.textContent).toBe("Sem cliente"));
    expect(document.activeElement).toBe(nameLine);
    expectNoWrites();
  });

  it("não mexe no foco de quem foi a outro controle antes de o aviso sair", async () => {
    getCustomerLink.mockReset();
    getCustomerLink.mockRejectedValueOnce(new Error("rede"));
    renderDetail();
    await screen.findByText(itemName);
    const retry = await screen.findByRole("button", RETRY);
    const read = hold<SaleCustomerLinkReadModel>(getCustomerLink);
    holdFocus(retry);
    const other = screen.getByRole("button", { name: "Outro controle" });
    act(() => {
      other.focus();
    });
    fireEvent.blur(retry);

    fireEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole("button", RETRY)).toBeNull());
    expect(document.activeElement).toBe(other);
    await settleLateRead(() => read.resolve(NO_CUSTOMER_LINK));
    expect(document.activeElement).toBe(other);
    expectNoWrites();
  });
});
