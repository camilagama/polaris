// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BRUNO_OPTION = /^Bruno /;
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
import { settleLateRead } from "../lib/late-read-test-support";
import { SaleCustomerPanel, useSaleCustomerLink } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const bruno = "b0000000-0000-4000-8000-000000000002";
const SAVING = "Salvando…";
const RELOADED_LINK = "Recarregamos";
const RELOADED_LIST = "Atualizamos a lista";
const LINK_FULL =
  "Outra pessoa alterou o cliente desta venda. Recarregamos o estado atual; nada foi alterado agora. Revise e tente novamente.";
const LINK_SHORT =
  "Outra pessoa alterou o cliente desta venda. Nada foi alterado agora. Revise e tente novamente.";
const LIST_FULL =
  "O cliente escolhido foi arquivado e não pode receber vendas. Atualizamos a lista; escolha outro cliente.";
const LIST_SHORT =
  "O cliente escolhido foi arquivado e não pode receber vendas. Escolha outro cliente.";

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

const CUSTOMERS = {
  customers: [customer(ana, "Ana"), customer(bruno, "Bruno")],
};

const LINK: SaleCustomerLinkReadModel = {
  current: { customerId: ana, version: 1 },
  history: [],
  saleId,
};

function refusal(reason: string) {
  return Object.assign(new Error(reason), {
    code: "CONFLICT",
    data: { reason },
  });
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

/** The link ready, the list read and the second customer picked, with the next change refused. */
async function readyToRefuse(error: Error) {
  reassignCustomer.mockRejectedValue(error);
  const hook = renderHook(
    () => useSaleCustomerLink({ organizationId, saleId }),
    { wrapper }
  );
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  act(() => hook.result.current.openChoice());
  await waitFor(() =>
    expect(hook.result.current.picker.kind).not.toBe("loading")
  );
  act(() => hook.result.current.handleSelect(bruno));
  return hook;
}

function messageOf(
  hook: Awaited<ReturnType<typeof readyToRefuse>>
): string | null {
  return hook.result.current.status.message;
}

function submit(hook: Awaited<ReturnType<typeof readyToRefuse>>) {
  let outcome: Promise<void> = Promise.resolve();
  act(() => {
    outcome = hook.result.current.submitChoice(SUBMIT_EVENT);
  });
  return outcome;
}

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
    Promise.resolve(customer(id, id === ana ? "Ana" : "Bruno"))
  );
});

afterEach(cleanup);

describe("a releitura da recusa ultrapassada por outra", () => {
  it("vínculo: a mais nova falha, a frase não diz que recarregou", async () => {
    const second = deferred<SaleCustomerLinkReadModel>();
    const third = deferred<SaleCustomerLinkReadModel>();
    getCustomerLink
      .mockResolvedValueOnce(LINK)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    listCustomers.mockResolvedValue(CUSTOMERS);
    const hook = await readyToRefuse(
      refusal("sale_customer_link_version_conflict")
    );
    const outcome = submit(hook);

    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(2));
    act(() => hook.result.current.handleRefresh());
    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(3));
    await settleLateRead(() => second.resolve(LINK));
    expect(messageOf(hook)).toBe(SAVING);
    await act(async () => {
      third.reject(new Error("leitura falhou"));
      await outcome;
    });

    expect(messageOf(hook)).toBe(LINK_SHORT);
    expect(messageOf(hook)).not.toContain(RELOADED_LINK);
  });

  it("vínculo: a mais nova lê, a frase completa aparece", async () => {
    const second = deferred<SaleCustomerLinkReadModel>();
    const third = deferred<SaleCustomerLinkReadModel>();
    getCustomerLink
      .mockResolvedValueOnce(LINK)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    listCustomers.mockResolvedValue(CUSTOMERS);
    const hook = await readyToRefuse(
      refusal("sale_customer_link_version_conflict")
    );
    const outcome = submit(hook);

    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(2));
    act(() => hook.result.current.handleRefresh());
    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(3));
    await settleLateRead(() => second.reject(new Error("leitura falhou")));
    expect(messageOf(hook)).toBe(SAVING);
    await act(async () => {
      third.resolve(LINK);
      await outcome;
    });

    expect(messageOf(hook)).toBe(LINK_FULL);
  });

  it("lista de clientes: a mais nova falha, a frase não diz que atualizou", async () => {
    const second = deferred<typeof CUSTOMERS>();
    const third = deferred<typeof CUSTOMERS>();
    getCustomerLink.mockResolvedValue(LINK);
    listCustomers
      .mockResolvedValueOnce(CUSTOMERS)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    const hook = await readyToRefuse(refusal("sale_customer_archived"));
    const outcome = submit(hook);

    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(2));
    act(() => hook.result.current.openChoice());
    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(3));
    await settleLateRead(() => second.resolve(CUSTOMERS));
    expect(messageOf(hook)).toBe(SAVING);
    await act(async () => {
      third.reject(new Error("leitura falhou"));
      await outcome;
    });

    expect(messageOf(hook)).toBe(LIST_SHORT);
    expect(messageOf(hook)).not.toContain(RELOADED_LIST);
  });

  it("lista de clientes: a mais nova lê, a frase completa aparece", async () => {
    const second = deferred<typeof CUSTOMERS>();
    const third = deferred<typeof CUSTOMERS>();
    getCustomerLink.mockResolvedValue(LINK);
    listCustomers
      .mockResolvedValueOnce(CUSTOMERS)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    const hook = await readyToRefuse(refusal("sale_customer_archived"));
    const outcome = submit(hook);

    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(2));
    act(() => hook.result.current.openChoice());
    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(3));
    await settleLateRead(() => second.reject(new Error("leitura falhou")));
    expect(messageOf(hook)).toBe(SAVING);
    await act(async () => {
      third.resolve(CUSTOMERS);
      await outcome;
    });

    expect(messageOf(hook)).toBe(LIST_FULL);
  });

  it("ao sair da página a espera termina sem aviso e sem erro solto", async () => {
    const second = deferred<SaleCustomerLinkReadModel>();
    const third = deferred<SaleCustomerLinkReadModel>();
    getCustomerLink
      .mockResolvedValueOnce(LINK)
      .mockReturnValueOnce(second.promise)
      .mockReturnValueOnce(third.promise);
    listCustomers.mockResolvedValue(CUSTOMERS);
    const hook = await readyToRefuse(
      refusal("sale_customer_link_version_conflict")
    );
    const outcome = submit(hook);

    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(2));
    act(() => hook.result.current.handleRefresh());
    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(3));
    hook.unmount();
    second.resolve(LINK);

    await expect(outcome).resolves.toBeUndefined();
    third.reject(new Error("leitura falhou"));
  });
});

describe("cliente arquivado, com a lista ainda sendo relida", () => {
  it("a recusa só aparece quando a releitura termina", async () => {
    reassignCustomer.mockRejectedValue(refusal("sale_customer_archived"));
    const reread = deferred<typeof CUSTOMERS>();
    getCustomerLink.mockResolvedValue(LINK);
    listCustomers
      .mockResolvedValueOnce(CUSTOMERS)
      .mockReturnValueOnce(reread.promise);
    render(
      <SaleCustomerPanel
        headingLevel={2}
        organizationId={organizationId}
        saleId={saleId}
      />,
      { wrapper }
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Trocar cliente" })
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      await within(dialog).findByRole("combobox", { name: "Cliente" })
    );
    await userEvent.click(
      await screen.findByRole("option", { name: BRUNO_OPTION })
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Trocar cliente" })
    );

    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(2));
    const text = () => document.body.textContent ?? "";
    expect(text()).not.toContain("foi arquivado");
    expect(text()).not.toContain(RELOADED_LIST);

    reread.resolve(CUSTOMERS);
    await waitFor(() => expect(text()).toContain(LIST_FULL));
  });
});
