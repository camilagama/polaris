// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const reassignCustomer = vi.fn();
const listCustomers = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      getCustomerLink: (input: unknown) => getCustomerLink(input),
      reassignCustomer: (input: unknown) => reassignCustomer(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import type { SaleCustomerLinkChange } from "./sale-customer-link-model";
import { useSaleCustomerLink } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const firstSale = "77777777-7777-4777-8777-777777777777";
const secondSale = "88888888-8888-4888-8888-888888888888";
const ana = "a0000000-0000-4000-8000-000000000001";
const bruno = "b0000000-0000-4000-8000-000000000002";
const NAMES: Record<string, string> = { [ana]: "Ana", [bruno]: "Bruno" };

function customer(id: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name: NAMES[id] ?? id,
    notes: null,
    organizationId,
    phone: "+55 11 99999-0000",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

function linkOf(
  saleId: string,
  customerId: string,
  version: number
): SaleCustomerLinkReadModel {
  return { current: { customerId, version }, history: [], saleId };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      {children}
    </StaticOrganizationProvider>
  );
}

const SUBMIT_EVENT = {
  preventDefault: () => undefined,
} as unknown as FormEvent<HTMLFormElement>;

type Hook = ReturnType<
  typeof renderHook<ReturnType<typeof useSaleCustomerLink>, { saleId: string }>
>;

function mountLink(saleId: string) {
  return renderHook(
    ({ saleId: id }: { saleId: string }) =>
      useSaleCustomerLink({ organizationId, saleId: id }),
    { initialProps: { saleId }, wrapper }
  );
}

/** The first customer is linked, the second is picked, and the change to the second is sent and left waiting. */
async function sendChangeToBruno(
  change: Promise<SaleCustomerLinkChange>
): Promise<{ hook: Hook; outcome: Promise<void> }> {
  reassignCustomer.mockReturnValue(change);
  const hook = mountLink(firstSale);
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  act(() => hook.result.current.openChoice());
  await waitFor(() =>
    expect(hook.result.current.picker.kind).not.toBe("loading")
  );
  act(() => hook.result.current.handleSelect(bruno));
  let outcome: Promise<void> = Promise.resolve();
  act(() => {
    outcome = hook.result.current.submitChoice(SUBMIT_EVENT);
  });
  await waitFor(() => expect(reassignCustomer).toHaveBeenCalledTimes(1));
  return { hook, outcome };
}

function shown(hook: Hook) {
  return {
    error: hook.result.current.currentView.kind === "error",
    label: hook.result.current.currentView.label,
    linked: hook.result.current.linkedCustomerId,
    status: hook.result.current.status.kind,
  };
}

/** Settles the old read and drains every promise step it triggers, however many the read gains. */
async function settleLateRead(settle: () => void) {
  vi.useFakeTimers();
  try {
    await act(async () => {
      settle();
      await vi.advanceTimersByTimeAsync(0);
    });
  } finally {
    vi.useRealTimers();
  }
}

const SAVED_TO_BRUNO: SaleCustomerLinkChange = {
  changed: true,
  link: linkOf(firstSale, bruno, 2),
};

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    reassignCustomer,
    listCustomers,
  ]) {
    mock.mockReset();
  }
  getCustomer.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(customer(id))
  );
  listCustomers.mockResolvedValue({
    customers: [customer(ana), customer(bruno)],
  });
});

afterEach(cleanup);

describe("a leitura do vínculo pedida antes de o comando ser salvo", () => {
  it("responde com o vínculo velho depois do salvo: o cliente novo fica", async () => {
    const oldRead = deferred<SaleCustomerLinkReadModel>();
    const change = deferred<SaleCustomerLinkChange>();
    getCustomerLink
      .mockResolvedValueOnce(linkOf(firstSale, ana, 1))
      .mockReturnValueOnce(oldRead.promise);
    const { hook, outcome } = await sendChangeToBruno(change.promise);

    act(() => hook.result.current.handleRefresh());
    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(2));
    await act(async () => {
      change.resolve(SAVED_TO_BRUNO);
      await outcome;
    });
    expect(shown(hook).linked).toBe(bruno);
    await waitFor(() => expect(shown(hook).label).toBe("Bruno"));

    await settleLateRead(() => oldRead.resolve(linkOf(firstSale, ana, 1)));

    expect(shown(hook)).toEqual({
      error: false,
      label: "Bruno",
      linked: bruno,
      status: "success",
    });
  });

  it("falha depois do salvo: o cliente novo fica e nenhum erro de carga aparece", async () => {
    const oldRead = deferred<SaleCustomerLinkReadModel>();
    const change = deferred<SaleCustomerLinkChange>();
    getCustomerLink
      .mockResolvedValueOnce(linkOf(firstSale, ana, 1))
      .mockReturnValueOnce(oldRead.promise);
    const { hook, outcome } = await sendChangeToBruno(change.promise);

    act(() => hook.result.current.handleRefresh());
    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(2));
    await act(async () => {
      change.resolve(SAVED_TO_BRUNO);
      await outcome;
    });
    await waitFor(() => expect(shown(hook).label).toBe("Bruno"));

    await settleLateRead(() => oldRead.reject(new Error("leitura falhou")));

    expect(shown(hook)).toEqual({
      error: false,
      label: "Bruno",
      linked: bruno,
      status: "success",
    });
  });
});

describe("a leitura do vínculo da venda anterior", () => {
  it("responde atrasada depois da troca de venda: a segunda mostra o vínculo dela", async () => {
    const firstRead = deferred<SaleCustomerLinkReadModel>();
    getCustomerLink.mockImplementation(({ saleId }: { saleId: string }) =>
      saleId === firstSale
        ? firstRead.promise
        : Promise.resolve(linkOf(secondSale, bruno, 3))
    );
    const hook = mountLink(firstSale);
    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(1));

    hook.rerender({ saleId: secondSale });
    await waitFor(() => expect(shown(hook).linked).toBe(bruno));
    await waitFor(() => expect(shown(hook).label).toBe("Bruno"));

    await settleLateRead(() => firstRead.resolve(linkOf(firstSale, ana, 1)));

    expect(shown(hook)).toMatchObject({
      error: false,
      label: "Bruno",
      linked: bruno,
    });
    expect(hook.result.current.ready).toBe(true);
  });
});
