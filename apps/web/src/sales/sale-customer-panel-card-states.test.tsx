// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      getCustomerLink: (input: unknown) => getCustomerLink(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const NEVER_HAD = /esta venda nunca teve cliente/;
const ANY_NEVER_HAD = /nunca teve cliente/i;
const HISTORY = "Histórico do cliente da venda";

const ANA: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  email: null,
  id: ana,
  name: "Ana",
  notes: null,
  organizationId,
  phone: "11988887777",
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

const NO_CUSTOMER: SaleCustomerLinkReadModel = {
  current: { customerId: null, version: 0 },
  history: [],
  saleId,
};

const WITH_ANA: SaleCustomerLinkReadModel = {
  current: { customerId: ana, version: 1 },
  history: [
    {
      action: "assign",
      createdAt: "2026-05-01T12:00:00.000Z",
      customerId: ana,
      version: 1,
    },
  ],
  saleId,
};

function renderPanel(headingLevel: 2 | 3 = 2) {
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <SaleCustomerPanel
        headingLevel={headingLevel}
        organizationId={organizationId}
        saleId={saleId}
      />
    </StaticOrganizationProvider>
  );
}

beforeEach(() => {
  getCustomerLink.mockReset();
  getCustomer.mockReset();
  listCustomers.mockReset();
  getCustomer.mockResolvedValue(ANA);
});

afterEach(cleanup);

describe("o que o cartão do cliente diz em cada estado", () => {
  it("não afirma que a venda nunca teve cliente antes de ler", async () => {
    let answer: (value: SaleCustomerLinkReadModel) => void = () => undefined;
    getCustomerLink.mockReturnValue(
      new Promise<SaleCustomerLinkReadModel>((resolve) => {
        answer = resolve;
      })
    );
    renderPanel();
    expect(screen.queryByText(ANY_NEVER_HAD)).toBeNull();
    answer(NO_CUSTOMER);
    expect(await screen.findByText(NEVER_HAD)).toBeTruthy();
  });

  it.each([
    [2, 3],
    [3, 4],
  ] as const)(
    "com o cartão no nível %i, o histórico é o subtítulo de nível %i",
    async (card, history) => {
      getCustomerLink.mockResolvedValue(WITH_ANA);
      renderPanel(card);
      const heading = await screen.findByRole("heading", { name: HISTORY });
      expect(heading.tagName).toBe(`H${history}`);
    }
  );

  it("quando o nome não é lido, pede para tentar de novo só no botão", async () => {
    getCustomerLink.mockResolvedValue(WITH_ANA);
    getCustomer.mockRejectedValue(new Error("rede"));
    renderPanel();
    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    const line = retry.closest("dd");
    expect(line?.textContent).toContain("Não foi possível");
    expect(line?.textContent).not.toContain("Tente novamente");
  });
});
