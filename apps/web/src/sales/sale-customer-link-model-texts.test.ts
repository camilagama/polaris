import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  beginLinkSubmission,
  buildLinkCommand,
  customersLoaded,
  INVALID_SALE_ID_MESSAGE,
  initialLinkPanelState,
  type LinkPanelState,
  linkLoaded,
  mapLinkError,
  pickerView,
  SALE_ID_MISSING_MESSAGE,
} from "./sale-customer-link-model";

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const context = { organizationId, saleId };

function customer(id: string, name: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: `${name.toLowerCase()}@example.com`,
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
    history: [],
    saleId,
  };
}

function ready(
  value: SaleCustomerLinkReadModel,
  list: readonly CustomerReadModel[]
): LinkPanelState {
  return customersLoaded(linkLoaded(initialLinkPanelState(), value), list);
}

const reasonRows = [
  {
    code: "CONFLICT",
    message:
      "Outra pessoa alterou o cliente desta venda. Recarregamos o estado atual; nada foi alterado agora. Revise e tente novamente.",
    reason: "sale_customer_link_version_conflict",
    reloadCustomers: false,
    reloadLink: true,
  },
  {
    code: "CONFLICT",
    message:
      "Essa ação não serve para o estado atual da venda (por exemplo, ela já tem cliente). Recarregamos o estado atual; nada foi alterado.",
    reason: "sale_customer_link_state_conflict",
    reloadCustomers: false,
    reloadLink: true,
  },
  {
    code: "CONFLICT",
    message:
      "O cliente escolhido foi arquivado e não pode receber vendas. Atualizamos a lista; escolha outro cliente.",
    reason: "sale_customer_archived",
    reloadCustomers: true,
    reloadLink: false,
  },
  {
    code: "NOT_FOUND",
    message:
      "O cliente escolhido não existe mais nesta loja. Atualizamos a lista; escolha outro cliente.",
    reason: "customer_not_found",
    reloadCustomers: true,
    reloadLink: false,
  },
  {
    code: "NOT_FOUND",
    message:
      "Esta venda não foi encontrada nesta loja. Abra a venda pelo Histórico.",
    reason: "sale_not_found",
    reloadCustomers: false,
    reloadLink: false,
  },
  {
    code: "BAD_REQUEST",
    message: "O Polaris recusou os dados do pedido. Revise e tente novamente.",
    reason: "invalid_sale_customer_link",
    reloadCustomers: false,
    reloadLink: false,
  },
] as const;

describe("customer link refusals: one sentence and its reloads per reason", () => {
  it.each(reasonRows)(
    "$reason ($code) says its own sentence and reloads what it must",
    ({ code, message, reason, reloadCustomers, reloadLink }) => {
      expect(mapLinkError({ code, data: { reason } })).toEqual({
        message,
        reason,
        reloadCustomers,
        reloadLink,
      });
    }
  );

  it("uses a different sentence for each of the six reasons", () => {
    const messages = reasonRows.map(
      ({ code, reason }) => mapLinkError({ code, data: { reason } }).message
    );
    expect(new Set(messages).size).toBe(6);
    expect(new Set(reasonRows.map((row) => row.message)).size).toBe(6);
  });
});

describe("customer link refusals: code without a known reason", () => {
  const plainRows = [
    {
      code: "UNAUTHORIZED",
      message: "O vínculo do cliente com a venda não foi alterado.",
      reloadCustomers: false,
      reloadLink: false,
    },
    {
      code: "FORBIDDEN",
      message: "Sua conta não tem acesso a esta loja ou a esta ação.",
      reloadCustomers: false,
      reloadLink: false,
    },
    {
      code: "BAD_REQUEST",
      message:
        "O Polaris recusou os dados do pedido. Revise e tente novamente.",
      reloadCustomers: false,
      reloadLink: false,
    },
    {
      code: "NOT_FOUND",
      message:
        "A venda ou o cliente não foi encontrado nesta loja. Escolha outro cliente ou abra a venda pelo Histórico.",
      reloadCustomers: true,
      reloadLink: true,
    },
    {
      code: "CONFLICT",
      message:
        "O estado da venda ou do cliente mudou. Recarregamos os dados; revise e tente novamente.",
      reloadCustomers: true,
      reloadLink: true,
    },
  ] as const;

  it.each(plainRows)(
    "$code without a reason says its sentence",
    ({ code, message, reloadCustomers, reloadLink }) => {
      expect(mapLinkError({ code })).toEqual({
        message,
        reason: null,
        reloadCustomers,
        reloadLink,
      });
    }
  );

  it("uses a different sentence for each of the five codes", () => {
    expect(new Set(plainRows.map((row) => row.message)).size).toBe(5);
  });

  it.each(["UNAUTHORIZED", "FORBIDDEN"])(
    "%s drops any reason the server sent",
    (code) => {
      expect(
        mapLinkError({ code, data: { reason: "something_new" } }).reason
      ).toBeNull();
    }
  );

  it.each(["BAD_REQUEST", "NOT_FOUND", "CONFLICT"])(
    "%s keeps an unknown reason and the sentence of its code",
    (code) => {
      const row = plainRows.find((candidate) => candidate.code === code);
      expect(mapLinkError({ code, data: { reason: "something_new" } })).toEqual(
        {
          message: row?.message,
          reason: "something_new",
          reloadCustomers: row?.reloadCustomers,
          reloadLink: row?.reloadLink,
        }
      );
    }
  );
});

describe("customer link refusals: network, server and unknown failures", () => {
  const unknownMessage =
    "Não foi possível concluir agora. Recarregamos o estado da venda para você conferir antes de tentar novamente.";

  it.each([
    ["network", new TypeError("Failed to fetch")],
    ["5xx", { code: "SERVICE_UNAVAILABLE" }],
    ["unknown", new Error("boom")],
  ])("%s says the sentence and reloads only the link", (_label, error) => {
    expect(mapLinkError(error)).toEqual({
      message: unknownMessage,
      reason: null,
      reloadCustomers: false,
      reloadLink: true,
    });
  });
});

describe("customer link command refused before any request", () => {
  it("says to wait while the sale is still loading", () => {
    expect(
      buildLinkCommand(initialLinkPanelState(), "assign", context)
    ).toEqual({ message: "Aguarde o carregamento da venda.", ok: false });
  });

  it("says the action is unavailable when the state does not offer it", () => {
    expect(
      buildLinkCommand(
        ready(link(ana), [customer(ana, "Ana")]),
        "assign",
        context
      )
    ).toEqual({
      message: "Esta ação não está disponível para o estado atual da venda.",
      ok: false,
    });
  });

  it("says to wait for the operation in progress while unassigning", () => {
    const state = beginLinkSubmission(
      ready(link(ana), [customer(ana, "Ana")]),
      "unassign"
    );
    expect(buildLinkCommand(state, "unassign", context)).toEqual({
      message: "Aguarde a alteração em andamento.",
      ok: false,
    });
  });
});

describe("sale identifier and picker sentences", () => {
  it("says to choose the sale in the history when the address has no sale", () => {
    expect(SALE_ID_MISSING_MESSAGE).toBe(
      "Escolha a venda no histórico para ver o detalhe e o cliente dela."
    );
  });

  it("says the address does not point to a sale when it is not a UUID", () => {
    expect(INVALID_SALE_ID_MESSAGE).toBe(
      "Este endereço não aponta para uma venda. Escolha a venda no histórico."
    );
  });

  it("does not say 'outro' when the sale has no customer and the store has none active", () => {
    expect(pickerView(ready(link(null), []))).toEqual({
      href: "/customers",
      kind: "empty",
      message:
        "Você ainda não tem cliente ativo. Cadastre ou restaure um na tela de clientes.",
    });
  });

  it("does not say 'outro' when the current customer is archived and the store has none active", () => {
    const archived: CustomerReadModel = {
      ...customer(ana, "Ana"),
      archivedAt: "2026-02-01T00:00:00.000Z",
      status: "archived",
    };
    expect(pickerView(ready(link(ana), [archived]))).toEqual({
      href: "/customers",
      kind: "empty",
      message:
        "Você ainda não tem cliente ativo. Cadastre ou restaure um na tela de clientes.",
    });
  });

  it("keeps 'outro' when the sale has a customer and there is no alternative", () => {
    expect(pickerView(ready(link(ana), [customer(ana, "Ana")]))).toEqual({
      href: "/customers",
      kind: "empty",
      message:
        "Nenhum outro cliente ativo para escolher. Cadastre ou restaure um cliente na tela de clientes.",
    });
  });
});
