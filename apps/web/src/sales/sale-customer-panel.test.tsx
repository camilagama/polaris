// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BRUNO_OPTION = /^Bruno /;
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const assignCustomer = vi.fn();
const listCustomers = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      assignCustomer: (input: unknown) => assignCustomer(input),
      getCustomerLink: (input: unknown) => getCustomerLink(input),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";

const TOTAL_TEXT = /R\$\s?310,90/;
const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const bruno = "b0000000-0000-4000-8000-000000000002";

function customer(id: string, name: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name,
    notes: null,
    organizationId,
    phone: "+55 11 99999-0000",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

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

function renderPanel() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <SaleCustomerPanel
        headingLevel={2}
        organizationId={organizationId}
        saleId={saleId}
      />
    </StaticOrganizationProvider>
  );
}

function expectErrorAlert(alert: HTMLElement) {
  expect(alert.getAttribute("data-slot")).toBe("alert");
  expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
  expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
  expect(
    alert.querySelector('[data-slot="alert-description"]')?.className
  ).toContain("[overflow-wrap:anywhere]");
}

const refused = () =>
  Object.assign(new Error("recusado"), { code: "FORBIDDEN" });

beforeEach(() => {
  getCustomerLink.mockReset();
  getCustomer.mockReset();
  assignCustomer.mockReset();
  listCustomers.mockReset();
  listCustomers.mockResolvedValue({
    customers: [customer(ana, "Ana"), customer(bruno, "Bruno")],
  });
});

afterEach(cleanup);

describe("the customer panel of a sale", () => {
  it("reads no customer at all while the sale has none", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    renderPanel();
    await screen.findByText("Sem cliente");
    await screen.findByRole("button", { name: "Associar cliente" });
    expect(getCustomer).not.toHaveBeenCalled();
    expect(listCustomers).not.toHaveBeenCalled();
  });

  it("reads only the customer of the sale, never the list, and names it", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    getCustomer.mockResolvedValue(customer(ana, "Ana Atual"));
    renderPanel();
    await screen.findByText("Carregando cliente…");
    await screen.findAllByText("Ana Atual");
    expect(getCustomer).toHaveBeenCalledTimes(1);
    expect(getCustomer).toHaveBeenCalledWith({ id: ana, organizationId });
    expect(listCustomers).not.toHaveBeenCalled();
  });

  it("shows what the customer bought from the same read that names it, with no read of its own", async () => {
    vi.useFakeTimers({
      now: new Date("2026-11-21T15:00:00.000Z"),
      toFake: ["Date"],
    });
    try {
      getCustomerLink.mockResolvedValue(link(ana));
      getCustomer.mockResolvedValue({
        ...customer(ana, "Ana Atual"),
        summary: {
          lastPurchaseOn: "2026-11-21",
          purchaseCount: 4,
          totalSpent: "310.9",
        },
      });
      renderPanel();
      const terms = await screen.findByText("Total gasto");
      const list = terms.closest("dl");
      expect(list).not.toBeNull();
      expect(within(list as HTMLElement).getByText("Compras").tagName).toBe(
        "DT"
      );
      expect(within(list as HTMLElement).getByText("4").tagName).toBe("DD");
      expect(within(list as HTMLElement).getByText("Hoje").tagName).toBe("DD");
      expect(within(list as HTMLElement).getByText(TOTAL_TEXT)).toBeTruthy();
      expect(getCustomer).toHaveBeenCalledTimes(1);
      expect(listCustomers).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows no summary when the answer has none (an older server) or the customer was anonymized", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    getCustomer.mockResolvedValue(customer(ana, "Ana Atual"));
    const first = renderPanel();
    await screen.findAllByText("Ana Atual");
    expect(screen.queryByText("Total gasto")).toBeNull();
    expect(screen.queryByText("Ainda sem compras.")).toBeNull();
    first.unmount();

    getCustomer.mockResolvedValue({
      ...customer(ana, "Cliente anonimizado"),
      anonymizedAt: "2026-02-01T00:00:00.000Z",
      summary: { lastPurchaseOn: null, purchaseCount: 0, totalSpent: "0" },
    });
    renderPanel();
    await screen.findAllByText("Cliente anonimizado");
    expect(screen.queryByText("Ainda sem compras.")).toBeNull();
  });

  it("says Ainda sem compras. for a customer with no purchase, and nothing while it is read", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    let answer: (value: CustomerReadModel) => void = () => undefined;
    getCustomer.mockReturnValue(
      new Promise<CustomerReadModel>((resolve) => {
        answer = resolve;
      })
    );
    renderPanel();
    await screen.findByText("Carregando cliente…");
    expect(screen.queryByText("Ainda sem compras.")).toBeNull();
    answer({
      ...customer(ana, "Ana Atual"),
      summary: { lastPurchaseOn: null, purchaseCount: 0, totalSpent: "0" },
    });
    await screen.findByText("Ainda sem compras.");
    expect(screen.queryByText("Total gasto")).toBeNull();
  });

  it("reads the list only when the choice of customer opens", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    renderPanel();
    const open = await screen.findByRole("button", {
      name: "Associar cliente",
    });
    expect(listCustomers).not.toHaveBeenCalled();
    await userEvent.click(open);
    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(1));
    expect(listCustomers).toHaveBeenCalledWith({
      organizationId,
      status: "all",
    });
    expect(getCustomer).not.toHaveBeenCalled();
  });

  it("asks Nome, telefone ou e-mail under the narrow empty field once the list is read", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Associar cliente" })
    );
    const field = await screen.findByRole<HTMLInputElement>("combobox", {
      name: "Cliente",
    });
    const described = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(
      "Nome, telefone ou e-mail"
    );
  });

  it("says the read of the name failed on the name's own line, with Tentar novamente that reads only that customer again", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    getCustomer.mockRejectedValueOnce(refused());
    renderPanel();
    const line = (await screen.findByText("Cliente atual")).parentElement;
    if (line === null) {
      throw new Error("the name line is missing");
    }
    await within(line).findByText(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(screen.getByRole("button", { name: "Trocar cliente" })).toBeTruthy();
    expect(getCustomerLink).toHaveBeenCalledTimes(1);

    getCustomer.mockResolvedValueOnce(customer(ana, "Ana Atual"));
    await userEvent.click(
      within(line).getByRole("button", { name: "Tentar novamente" })
    );
    await within(line).findByText("Ana Atual");
    expect(getCustomer).toHaveBeenCalledTimes(2);
    expect(getCustomerLink).toHaveBeenCalledTimes(1);
    expect(listCustomers).not.toHaveBeenCalled();
  });

  it("keeps the focus on the name line and says the result after Tentar novamente", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    getCustomer.mockRejectedValueOnce(refused());
    renderPanel();
    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    retry.focus();
    let release: (value: CustomerReadModel) => void = () => undefined;
    getCustomer.mockReturnValueOnce(
      new Promise<CustomerReadModel>((resolve) => {
        release = resolve;
      })
    );
    await userEvent.click(retry);
    const line = (await screen.findByText("Cliente atual")).parentElement;
    const name = line?.querySelector("dd");
    expect(name).toBeTruthy();
    expect(document.activeElement).toBe(name);
    expect(document.activeElement).not.toBe(document.body);
    expect(within(name as HTMLElement).getByRole("status").textContent).toBe(
      "Carregando cliente…"
    );
    release(customer(ana, "Ana Atual"));
    await waitFor(() =>
      expect(within(name as HTMLElement).getByRole("status").textContent).toBe(
        "Ana Atual"
      )
    );
    expect(document.activeElement).toBe(name);
  });

  it("names a customer the sale no longer has in the history, reading the list when the panel opens", async () => {
    getCustomerLink.mockResolvedValue({
      current: { customerId: null, version: 2 },
      history: [
        {
          action: "assign",
          createdAt: "2026-05-01T12:00:00.000Z",
          customerId: ana,
          version: 1,
        },
        {
          action: "unassign",
          createdAt: "2026-05-02T12:00:00.000Z",
          customerId: null,
          version: 2,
        },
      ],
      saleId,
    });
    renderPanel();
    await screen.findByText("Cliente removido: Ana", { exact: false });
    expect(
      screen.getByText("Cliente associado: Ana", { exact: false })
    ).toBeTruthy();
    expect(listCustomers).toHaveBeenCalledTimes(1);
    expect(getCustomer).not.toHaveBeenCalled();
  });

  it("says Cliente indisponível in the history when the list cannot be read, without opening the choice", async () => {
    getCustomerLink.mockResolvedValue({
      current: { customerId: bruno, version: 2 },
      history: [
        {
          action: "assign",
          createdAt: "2026-05-01T12:00:00.000Z",
          customerId: ana,
          version: 1,
        },
        {
          action: "reassign",
          createdAt: "2026-05-02T12:00:00.000Z",
          customerId: bruno,
          version: 2,
        },
      ],
      saleId,
    });
    getCustomer.mockResolvedValue(customer(bruno, "Bruno"));
    listCustomers.mockRejectedValue(refused());
    renderPanel();
    await screen.findByText("Cliente associado: Cliente indisponível", {
      exact: false,
    });
    expect(
      screen.getByText("Cliente trocado: Bruno", { exact: false })
    ).toBeTruthy();
    expect(listCustomers).toHaveBeenCalledTimes(1);
  });

  it("draws the failed read of the customer list in the dialog as an error alert with the circle", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    listCustomers.mockRejectedValue(new Error("rede"));
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Associar cliente" })
    );
    const dialog = await screen.findByRole("dialog");
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toBe(
      "Não foi possível carregar os clientes.Tentar novamente"
    );
    expect(
      within(alert).getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
    expect(alert.getAttribute("data-slot")).toBe("alert");
    expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
    expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
  });

  it("draws the refusal of the link in the dialog, above the picker, as an error alert with the circle", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    assignCustomer.mockRejectedValue(refused());
    renderPanel();
    await userEvent.click(
      await screen.findByRole("button", { name: "Associar cliente" })
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      await within(dialog).findByRole("combobox", { name: "Cliente" })
    );
    await userEvent.click(
      await screen.findByRole("option", { name: BRUNO_OPTION })
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Associar cliente" })
    );
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expectErrorAlert(alert);
    expect(assignCustomer).toHaveBeenCalledTimes(1);
  });
});
