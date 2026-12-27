// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();
const assignCustomer = vi.fn();
const unassignCustomer = vi.fn();

const connection = vi.hoisted(() => {
  let online = true;
  const listeners = new Set<() => void>();
  return {
    get: () => online,
    set(value: boolean) {
      online = value;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
});

vi.mock("../lib/browser-connection", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await importOriginal<typeof import("../lib/browser-connection")>()),
    useConnectionOnline: () =>
      useSyncExternalStore(connection.subscribe, connection.get),
  };
});

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      assignCustomer: (input: unknown) => assignCustomer(input),
      getCustomerLink: (input: unknown) => getCustomerLink(input),
      unassignCustomer: (input: unknown) => unassignCustomer(input),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ConfirmedSalePanel } from "./sale-confirmed-panel";
import type { ConfirmedSaleView } from "./sale-form-model";

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const ASSOCIATE = { name: "Associar cliente" };
const SWITCH = { name: "Trocar cliente" };
const REMOVE = { name: "Remover cliente" };
const FIELD = { name: "Cliente" };
const ANA_OPTION = /^Ana /;
const REASON = "Precisa de conexão";

const SALE: ConfirmedSaleView = {
  headline: "Venda confirmada.",
  items: [],
  note: "O método não comprova o recebimento.",
  paymentDetails: [],
  replayed: false,
  saleDetails: [],
  saleId,
  summary: { itemCount: 1 },
  totals: [],
};

const ANA: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  email: null,
  id: ana,
  name: "Ana",
  notes: null,
  organizationId,
  phone: "+55 11 99999-0000",
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

function link(customerId: string | null): SaleCustomerLinkReadModel {
  return {
    current: { customerId, version: customerId === null ? 0 : 1 },
    history:
      customerId === null
        ? []
        : [
            {
              action: "assign",
              createdAt: "2026-05-01T12:00:00.000Z",
              customerId,
              version: 1,
            },
          ],
    saleId,
  };
}

function renderConfirmed() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ConfirmedSalePanel
        firstSale={false}
        organizationId={organizationId}
        panelRef={createRef()}
        sale={SALE}
      />
    </StaticOrganizationProvider>
  );
}

const goOffline = () => act(() => connection.set(false));
const goOnline = () => act(() => connection.set(true));

const reasonOf = (button: HTMLElement) =>
  (button.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

function expectOffWithReason(button: HTMLElement) {
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(reasonOf(button)).toContain(REASON);
}

function expectOn(button: HTMLElement) {
  expect(button.getAttribute("aria-disabled")).toBeNull();
  expect(screen.queryByText(REASON)).toBeNull();
}

const reads = () => [
  getCustomerLink.mock.calls.length,
  listCustomers.mock.calls.length,
  getCustomer.mock.calls.length,
];

beforeEach(() => {
  connection.set(true);
  getCustomerLink.mockReset().mockResolvedValue(link(null));
  getCustomer.mockReset().mockResolvedValue(ANA);
  listCustomers.mockReset().mockResolvedValue({ customers: [ANA] });
  assignCustomer.mockReset().mockResolvedValue({ customerId: ana, version: 1 });
  unassignCustomer
    .mockReset()
    .mockResolvedValue({ customerId: null, version: 2 });
});

afterEach(cleanup);

describe("cliente da venda confirmada sem conexão", () => {
  it("o botão diz o motivo, não lê nem envia, e volta a ligar", async () => {
    renderConfirmed();
    goOffline();
    const button = screen.getByRole("button", ASSOCIATE);
    expectOffWithReason(button);

    await userEvent.click(button);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(reads()).toEqual([0, 0, 0]);
    expect(assignCustomer).not.toHaveBeenCalled();

    goOnline();
    expectOn(screen.getByRole("button", ASSOCIATE));
    expect(reads()).toEqual([0, 0, 0]);
    await userEvent.click(screen.getByRole("button", ASSOCIATE));
    expect(await screen.findByRole("dialog", ASSOCIATE)).toBeTruthy();
  });

  it("o diálogo não envia, guarda a escolha e envia pelo mesmo botão na volta", async () => {
    renderConfirmed();
    await userEvent.click(screen.getByRole("button", ASSOCIATE));
    const dialog = await screen.findByRole("dialog", ASSOCIATE);
    const field = await within(dialog).findByRole<HTMLInputElement>(
      "combobox",
      FIELD
    );
    await userEvent.click(field);
    await userEvent.click(
      await screen.findByRole("option", { name: ANA_OPTION })
    );
    const submit = within(dialog).getByRole("button", ASSOCIATE);
    const readsBefore = reads();

    goOffline();
    expectOffWithReason(submit);
    await userEvent.click(submit);
    const form = submit.closest("form");
    if (!form) {
      throw new Error("o botão de envio saiu do formulário");
    }
    fireEvent.submit(form);

    expect(assignCustomer).not.toHaveBeenCalled();
    expect(reads()).toEqual(readsBefore);
    expect(field.value).toBe("Ana");
    expect(screen.queryByRole("alert")).toBeNull();

    goOnline();
    expectOn(submit);
    expect(assignCustomer).not.toHaveBeenCalled();
    await userEvent.click(submit);
    expect(assignCustomer).toHaveBeenCalledTimes(1);
    expect(assignCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: ana })
    );
  });

  it("com o diálogo dispensado, o botão do cartão não relê os clientes", async () => {
    renderConfirmed();
    await userEvent.click(screen.getByRole("button", ASSOCIATE));
    await screen.findByRole("dialog", ASSOCIATE);
    await userEvent.keyboard("{Escape}{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const readsBefore = reads();

    goOffline();
    const button = screen.getByRole("button", ASSOCIATE);
    expectOffWithReason(button);
    await userEvent.click(button);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(reads()).toEqual(readsBefore);
  });

  it("Trocar e Remover ficam desligados com o motivo e não abrem nada", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    renderConfirmed();
    await userEvent.click(screen.getByRole("button", ASSOCIATE));
    await screen.findByRole("button", SWITCH);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const readsBefore = reads();

    goOffline();
    expectOffWithReason(screen.getByRole("button", SWITCH));
    expectOffWithReason(screen.getByRole("button", REMOVE));
    await userEvent.click(screen.getByRole("button", SWITCH));
    await userEvent.click(screen.getByRole("button", REMOVE));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(reads()).toEqual(readsBefore);
    expect(unassignCustomer).not.toHaveBeenCalled();

    goOnline();
    expectOn(screen.getByRole("button", SWITCH));
    expectOn(screen.getByRole("button", REMOVE));
  });

  it("a pergunta de remover já aberta não envia sem conexão", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    renderConfirmed();
    await userEvent.click(screen.getByRole("button", ASSOCIATE));
    await userEvent.click(await screen.findByRole("button", REMOVE));
    const dialog = await screen.findByRole("dialog", {
      name: "Remover o cliente desta venda?",
    });
    const confirm = within(dialog).getByRole("button", REMOVE);

    goOffline();
    expectOffWithReason(confirm);
    await userEvent.click(confirm);

    expect(unassignCustomer).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBe(dialog);

    goOnline();
    expectOn(confirm);
    expect(unassignCustomer).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    expect(unassignCustomer).toHaveBeenCalledTimes(1);
  });
});
