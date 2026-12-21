import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  customersLoaded,
  customersLoadFailed,
  failureAfterReads,
  initialLinkPanelState,
  type LinkFailure,
  linkLoaded,
  mapLinkError,
  parseSaleId,
  readSaleIdParam,
  selectCustomer,
} from "./sale-customer-link-model";

const organizationId = "org_1";
const saleId = "0199c2d0-abcd-7abc-8def-0000000000af";
const ana = "a0000000-0000-4000-8000-000000000001";

const anaCustomer: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  email: "ana@example.com",
  id: ana,
  name: "Ana",
  notes: null,
  organizationId,
  phone: "+55 11 99999-0000",
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

const neverAssigned: SaleCustomerLinkReadModel = {
  current: { customerId: null, version: 0 },
  history: [],
  saleId,
};

describe("the sale identifier with letters in it", () => {
  it("is given back in lowercase, trimmed", () => {
    expect(parseSaleId(`  ${saleId.toUpperCase()} `)).toBe(saleId);
  });

  it("is read from the address in lowercase", () => {
    expect(readSaleIdParam(`?saleId=${saleId.toUpperCase()}`)).toEqual({
      kind: "valid",
      saleId,
    });
  });
});

describe("the choice of customer when the list fails to load", () => {
  it("is dropped, and does not come back with the next list", () => {
    const chosen = selectCustomer(
      customersLoaded(linkLoaded(initialLinkPanelState(), neverAssigned), [
        anaCustomer,
      ]),
      ana
    );
    expect(chosen.selectedCustomerId).toBe(ana);

    const failed = customersLoadFailed(chosen, new Error("rede"));
    expect(failed.selectedCustomerId).toBe("");

    const reloaded = customersLoaded(failed, [anaCustomer]);
    expect(reloaded.selectedCustomerId).toBe("");
  });
});

describe("the refusal text once the reads it asked for are over", () => {
  const refusals: [string, number, string, string][] = [
    [
      "sale_customer_link_version_conflict",
      409,
      "Outra pessoa alterou o cliente desta venda. Recarregamos o estado atual; nada foi alterado agora. Revise e tente novamente.",
      "Outra pessoa alterou o cliente desta venda. Nada foi alterado agora. Revise e tente novamente.",
    ],
    [
      "sale_customer_link_state_conflict",
      409,
      "Essa ação não serve para o estado atual da venda (por exemplo, ela já tem cliente). Recarregamos o estado atual; nada foi alterado.",
      "Essa ação não serve para o estado atual da venda (por exemplo, ela já tem cliente). Nada foi alterado.",
    ],
    [
      "sale_customer_archived",
      409,
      "O cliente escolhido foi arquivado e não pode receber vendas. Atualizamos a lista; escolha outro cliente.",
      "O cliente escolhido foi arquivado e não pode receber vendas. Escolha outro cliente.",
    ],
    [
      "customer_not_found",
      404,
      "O cliente escolhido não existe mais nesta loja. Atualizamos a lista; escolha outro cliente.",
      "O cliente escolhido não existe mais nesta loja. Escolha outro cliente.",
    ],
  ];

  it.each(refusals)(
    "keeps %s as it was when every read worked and shortens it when one failed",
    (reason, status, full, short) => {
      const failure = mapLinkError({
        code: status === 404 ? "NOT_FOUND" : "CONFLICT",
        data: { reason },
        status,
      });
      expect(failure.message).toBe(full);
      expect(failureAfterReads(failure, true)).toEqual(failure);
      expect(failureAfterReads(failure, false)).toEqual({
        ...failure,
        message: short,
      });
    }
  );

  it("shortens the generic conflict and the unknown failure the same way", () => {
    const conflict = mapLinkError({ code: "CONFLICT", status: 409 });
    expect(failureAfterReads(conflict, true)).toEqual(conflict);
    expect(failureAfterReads(conflict, false).message).toBe(
      "O estado da venda ou do cliente mudou. Revise e tente novamente."
    );
    const unknown = mapLinkError(new Error("rede"));
    expect(failureAfterReads(unknown, true)).toEqual(unknown);
    expect(failureAfterReads(unknown, false).message).toBe(
      "Não foi possível concluir agora. Confira o estado da venda antes de tentar novamente."
    );
  });

  it("leaves a refusal that has no shorter sentence alone", () => {
    const plain: LinkFailure = {
      message: "Outro texto.",
      reason: null,
      reloadCustomers: false,
      reloadLink: false,
    };
    expect(failureAfterReads(plain, false)).toBe(plain);
    expect(failureAfterReads(plain, true)).toBe(plain);
  });
});
