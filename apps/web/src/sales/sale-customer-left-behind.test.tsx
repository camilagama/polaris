// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();
const pauses: Array<() => void> = [];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown, options: unknown) => getCustomer(input, options),
      list: (input: unknown, options: unknown) => listCustomers(input, options),
    },
    sale: {
      getCustomerLink: (input: unknown, options: unknown) =>
        getCustomerLink(input, options),
    },
  },
}));
vi.mock("../lib/read-with-retry", async () => {
  const actual = await vi.importActual<typeof import("../lib/read-with-retry")>(
    "../lib/read-with-retry"
  );
  return {
    ...actual,
    readWithRetry: <T,>(
      read: (signal: AbortSignal) => Promise<T>,
      options: Parameters<typeof actual.readWithRetry>[1]
    ) =>
      actual.readWithRetry(read, {
        ...options,
        isOnline: () => true,
        mayRetry: () => true,
        wait: () =>
          new Promise<void>((resolve) => {
            pauses.push(resolve);
          }),
      }),
  };
});

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const ABORT_CHECK_MS = 250;
const NEVER = new Promise<never>(() => undefined);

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

const LINK: SaleCustomerLinkReadModel = {
  current: { customerId: ana, version: 1 },
  history: [],
  saleId,
};

function transientFailure() {
  return new TypeError("Failed to fetch");
}

function signalOf(mock: ReturnType<typeof vi.fn>): AbortSignal {
  const options = mock.mock.calls[0]?.[1] as { signal: AbortSignal };
  return options.signal;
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

async function openChoiceOnReadyPanel() {
  const view = renderPanel();
  await userEvent.click(
    await screen.findByRole("button", { name: "Trocar cliente" })
  );
  return view;
}

function releasePauses() {
  for (const resolve of pauses.splice(0)) {
    resolve();
  }
}

async function letTheWaitsSettle() {
  await new Promise<void>((done) => setImmediate(done));
}

beforeEach(() => {
  pauses.length = 0;
  for (const mock of [getCustomerLink, getCustomer, listCustomers]) {
    mock.mockReset();
  }
  getCustomerLink.mockResolvedValue(LINK);
  getCustomer.mockResolvedValue(ANA);
  listCustomers.mockResolvedValue({ customers: [ANA] });
});

afterEach(cleanup);

describe("a leitura da lista de clientes deixada para trás", () => {
  it("em curso: sair cancela o signal", async () => {
    listCustomers.mockReturnValue(NEVER);
    const view = await openChoiceOnReadyPanel();
    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(1));
    const signal = signalOf(listCustomers);
    expect(signal.aborted).toBe(false);
    view.unmount();
    await waitFor(() => expect(signal.aborted).toBe(true), {
      timeout: ABORT_CHECK_MS * 4,
    });
  });

  it("falha passageira e a pessoa sai: não lê de novo", async () => {
    listCustomers.mockRejectedValue(transientFailure());
    const view = await openChoiceOnReadyPanel();
    await waitFor(() => expect(pauses.length).toBe(1));
    expect(listCustomers).toHaveBeenCalledTimes(1);
    view.unmount();
    releasePauses();
    await letTheWaitsSettle();
    expect(listCustomers).toHaveBeenCalledTimes(1);
  });
});

describe("a leitura do nome do cliente atual deixada para trás", () => {
  it("em curso: sair cancela o signal", async () => {
    getCustomer.mockReturnValue(NEVER);
    const view = renderPanel();
    await waitFor(() => expect(getCustomer).toHaveBeenCalledTimes(1));
    const signal = signalOf(getCustomer);
    expect(signal.aborted).toBe(false);
    view.unmount();
    await waitFor(() => expect(signal.aborted).toBe(true), {
      timeout: ABORT_CHECK_MS * 4,
    });
  });

  it("falha passageira e a pessoa sai: não lê de novo", async () => {
    getCustomer.mockRejectedValue(transientFailure());
    const view = renderPanel();
    await waitFor(() => expect(pauses.length).toBe(1));
    expect(getCustomer).toHaveBeenCalledTimes(1);
    view.unmount();
    releasePauses();
    await letTheWaitsSettle();
    expect(getCustomer).toHaveBeenCalledTimes(1);
  });
});
