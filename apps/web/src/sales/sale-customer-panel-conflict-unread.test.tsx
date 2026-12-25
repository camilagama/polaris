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
import { SaleCustomerPanel } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const bruno = "b0000000-0000-4000-8000-000000000002";
const SWITCH = "Trocar cliente";
const SAVING_BUTTON = /Salvando/;
const RELOADED_LINK = "Recarregamos";
const RELOADED_LIST = "Atualizamos a lista";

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

const LINK: SaleCustomerLinkReadModel = {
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

function refusal(code: string, reason?: string) {
  return Object.assign(new Error(reason ?? code), {
    code,
    ...(reason === undefined ? {} : { data: { reason } }),
  });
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

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

async function refuseSwitchToBruno(): Promise<HTMLElement> {
  await userEvent.click(await screen.findByRole("button", { name: SWITCH }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(
    await within(dialog).findByRole("combobox", { name: "Cliente" })
  );
  await userEvent.click(
    await screen.findByRole("option", { name: BRUNO_OPTION })
  );
  await userEvent.click(within(dialog).getByRole("button", { name: SWITCH }));
  return dialog;
}

function pageText() {
  return document.body.textContent ?? "";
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
  getCustomerLink.mockResolvedValue(LINK);
  listCustomers.mockResolvedValue({
    customers: [customer(ana, "Ana"), customer(bruno, "Bruno")],
  });
});

afterEach(cleanup);

type Unread = "link" | "list";

const REFUSALS: readonly {
  complete: string;
  error: () => Error;
  name: string;
  short: string;
  unread: Unread;
}[] = [
  {
    complete:
      "Outra pessoa alterou o cliente desta venda. Recarregamos o estado atual; nada foi alterado agora. Revise e tente novamente.",
    error: () => refusal("CONFLICT", "sale_customer_link_version_conflict"),
    name: "conflito de versão",
    short:
      "Outra pessoa alterou o cliente desta venda. Nada foi alterado agora. Revise e tente novamente.",
    unread: "link",
  },
  {
    complete:
      "Essa ação não serve para o estado atual da venda (por exemplo, ela já tem cliente). Recarregamos o estado atual; nada foi alterado.",
    error: () => refusal("CONFLICT", "sale_customer_link_state_conflict"),
    name: "conflito de estado",
    short:
      "Essa ação não serve para o estado atual da venda (por exemplo, ela já tem cliente). Nada foi alterado.",
    unread: "link",
  },
  {
    complete:
      "O cliente escolhido foi arquivado e não pode receber vendas. Atualizamos a lista; escolha outro cliente.",
    error: () => refusal("CONFLICT", "sale_customer_archived"),
    name: "cliente arquivado",
    short:
      "O cliente escolhido foi arquivado e não pode receber vendas. Escolha outro cliente.",
    unread: "list",
  },
  {
    complete:
      "O cliente escolhido não existe mais nesta loja. Atualizamos a lista; escolha outro cliente.",
    error: () => refusal("NOT_FOUND", "customer_not_found"),
    name: "cliente que não existe mais",
    short:
      "O cliente escolhido não existe mais nesta loja. Escolha outro cliente.",
    unread: "list",
  },
  {
    complete:
      "O estado da venda ou do cliente mudou. Recarregamos os dados; revise e tente novamente.",
    error: () => refusal("CONFLICT"),
    name: "conflito sem motivo conhecido",
    short: "O estado da venda ou do cliente mudou. Revise e tente novamente.",
    unread: "list",
  },
  {
    complete:
      "Não foi possível concluir agora. Recarregamos o estado da venda para você conferir antes de tentar novamente.",
    error: () => new Error("sem resposta"),
    name: "falha sem resposta definida",
    short:
      "Não foi possível concluir agora. Confira o estado da venda antes de tentar novamente.",
    unread: "link",
  },
];

function failRereadOf(unread: Unread) {
  if (unread === "link") {
    getCustomerLink
      .mockResolvedValueOnce(LINK)
      .mockRejectedValue(new Error("leitura falhou"));
  } else {
    listCustomers
      .mockResolvedValueOnce({
        customers: [customer(ana, "Ana"), customer(bruno, "Bruno")],
      })
      .mockRejectedValue(new Error("leitura falhou"));
  }
}

describe("a recusa que pede releitura, com a releitura que falhou", () => {
  for (const refusalCase of REFUSALS) {
    it(`${refusalCase.name}: diz a frase curta, sem dizer que recarregou`, async () => {
      reassignCustomer.mockRejectedValue(refusalCase.error());
      failRereadOf(refusalCase.unread);
      renderPanel();
      await refuseSwitchToBruno();

      await waitFor(() => expect(pageText()).toContain(refusalCase.short));
      expect(pageText()).not.toContain(RELOADED_LINK);
      expect(pageText()).not.toContain(RELOADED_LIST);
      expect(pageText()).not.toContain(refusalCase.complete);
    });
  }
});

describe("a recusa que pede releitura, com a releitura que leu", () => {
  for (const refusalCase of REFUSALS) {
    it(`${refusalCase.name}: diz a frase completa`, async () => {
      reassignCustomer.mockRejectedValue(refusalCase.error());
      renderPanel();
      await refuseSwitchToBruno();

      await waitFor(() => expect(pageText()).toContain(refusalCase.complete));
    });
  }
});

describe("enquanto a releitura não acabou", () => {
  it("não diz que recarregou, mantém o envio e não manda outro comando", async () => {
    reassignCustomer.mockRejectedValue(
      refusal("CONFLICT", "sale_customer_link_version_conflict")
    );
    const reread = deferred<SaleCustomerLinkReadModel>();
    getCustomerLink
      .mockResolvedValueOnce(LINK)
      .mockReturnValueOnce(reread.promise);
    renderPanel();
    const dialog = await refuseSwitchToBruno();

    await waitFor(() => expect(getCustomerLink).toHaveBeenCalledTimes(2));
    const sending = within(dialog).getByRole("button", { name: SAVING_BUTTON });
    expect(sending.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(sending);
    expect(pageText()).not.toContain(RELOADED_LINK);
    expect(pageText()).not.toContain(RELOADED_LIST);
    expect(pageText()).not.toContain("Revise e tente novamente");
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeNull();

    reread.resolve(LINK);
    await waitFor(() =>
      expect(pageText()).toContain(
        "Outra pessoa alterou o cliente desta venda. Recarregamos o estado atual;"
      )
    );
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
  });
});

describe("a recusa que não pede releitura", () => {
  it("aparece na hora, sem esperar leitura nenhuma", async () => {
    reassignCustomer.mockRejectedValue(refusal("FORBIDDEN"));
    renderPanel();
    await refuseSwitchToBruno();

    await waitFor(() =>
      expect(pageText()).toContain(
        "Sua conta não tem acesso a esta loja ou a esta ação."
      )
    );
    expect(getCustomerLink).toHaveBeenCalledTimes(1);
  });
});
