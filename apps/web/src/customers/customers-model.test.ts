import type { CustomerReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { PLATFORM_CUT_REASON } from "../lib/connection";
import { CHANGE_OUTCOME_UNKNOWN } from "../lib/rpc-error";
import type { PendingCustomer } from "../offline/customer-create";
import type { PendingCustomerUpdate } from "../offline/customer-update";
import {
  customerErrorMessage,
  customerInitials,
  customerStatusLabel,
  editedCustomerNotice,
  filterCustomers,
  formatCustomerPhone,
  hasCustomerContact,
  lockedReasonFor,
  STATUS_OPTIONS,
  syncStateLabel,
} from "./customers-model";

const DUPLICATE_CHECK_FAILED =
  "Não foi possível verificar possíveis clientes repetidos. Tente novamente antes de salvar.";
const refusal = (code: string) => ({ code });
const customer = (overrides: Partial<CustomerReadModel> = {}) =>
  ({
    anonymizedAt: null,
    status: "active",
    ...overrides,
  }) as CustomerReadModel;
const created = (state: PendingCustomer["state"]) =>
  ({ state }) as PendingCustomer;
const edited = (state: PendingCustomerUpdate["state"]) =>
  ({ state }) as PendingCustomerUpdate;

describe("the contact of a customer", () => {
  it("needs a phone or an e-mail, and a blank one is none", () => {
    const draft = { email: "", name: "Ana", notes: "", phone: "" };
    expect(hasCustomerContact(draft)).toBe(false);
    expect(hasCustomerContact({ ...draft, phone: "   " })).toBe(false);
    expect(hasCustomerContact({ ...draft, phone: "11900000001" })).toBe(true);
    expect(hasCustomerContact({ ...draft, email: "ana@exemplo.com" })).toBe(
      true
    );
  });
});

describe("the phone of a customer as the list shows it (P-15)", () => {
  it("groups 11 digits as a mobile and 10 as a landline", () => {
    expect(formatCustomerPhone("11900000003")).toBe("(11) 90000-0003");
    expect(formatCustomerPhone("1130000003")).toBe("(11) 3000-0003");
  });

  it("leaves any other size, and anything typed with its own marks, as it was", () => {
    expect(formatCustomerPhone("900000003")).toBe("900000003");
    expect(formatCustomerPhone("+55 11 90000-0003")).toBe("+55 11 90000-0003");
    expect(formatCustomerPhone("(11) 90000-0003")).toBe("(11) 90000-0003");
    expect(formatCustomerPhone("5511900000003")).toBe("5511900000003");
    expect(formatCustomerPhone("")).toBe("");
  });
});

describe("what a saved edit of a customer says", () => {
  it("names the customer the server answered with when something changed", () => {
    expect(editedCustomerNotice(true, "Ana Lima Souza")).toBe(
      "Cliente “Ana Lima Souza” atualizado."
    );
  });

  it("says Nada mudou. and no name when the server found nothing to change", () => {
    expect(editedCustomerNotice(false, "Ana Lima")).toBe("Nada mudou.");
  });
});

describe("the tabs of the customer list", () => {
  it("name the two lists, Ativos and Arquivados", () => {
    expect(STATUS_OPTIONS).toEqual([
      ["active", "Ativos"],
      ["archived", "Arquivados"],
    ]);
  });
});

describe("the state of a customer in words", () => {
  it("puts anonymized before the lifecycle", () => {
    expect(customerStatusLabel(customer())).toBe("Ativo");
    expect(customerStatusLabel(customer({ status: "archived" }))).toBe(
      "Arquivado"
    );
    expect(
      customerStatusLabel(
        customer({ anonymizedAt: "2026-10-14T12:00:00.000Z" })
      )
    ).toBe("Anonimizado");
  });
});

describe("what waits for the server", () => {
  it("locks a customer that was created or edited here and not confirmed", () => {
    expect(lockedReasonFor(undefined, undefined)).toBeNull();
    expect(lockedReasonFor(created("pending"), undefined)).toBe(
      "Disponível depois que o cadastro for enviado."
    );
    expect(lockedReasonFor(undefined, edited("pending"))).toBe(
      "Disponível depois que a alteração for enviada."
    );
  });

  it("sends a refused edit to Pendências before another one", () => {
    expect(lockedReasonFor(undefined, edited("rejected"))).toBe(
      "A alteração foi recusada. Resolva em Pendências antes de alterar de novo."
    );
  });

  it("names the stage of a creation and of an edit apart", () => {
    expect(syncStateLabel(created("pending"), false)).toBe("Aguardando envio");
    expect(syncStateLabel(created("sending"), false)).toBe("Enviando…");
    expect(syncStateLabel(created("rejected"), false)).toBe(
      "Recusado no envio"
    );
    expect(syncStateLabel(edited("pending"), true)).toBe(
      "Alteração aguardando envio"
    );
    expect(syncStateLabel(edited("sending"), true)).toBe("Enviando alteração…");
    expect(syncStateLabel(edited("rejected"), true)).toBe(
      "Alteração recusada no envio"
    );
  });
});

describe("what the screen says when a call fails", () => {
  it("says what did not happen, per action, for a session that ended", () => {
    expect(customerErrorMessage(refusal("UNAUTHORIZED"), "archive")).toBe(
      "O cliente não foi arquivado."
    );
    expect(customerErrorMessage(refusal("UNAUTHORIZED"), "anonymize")).toBe(
      "O cliente não foi anonimizado."
    );
    expect(customerErrorMessage(refusal("UNAUTHORIZED"), "load")).toBe(
      "Não foi possível carregar os clientes."
    );
    expect(customerErrorMessage(refusal("UNAUTHORIZED"), "save")).toBe(
      "O cliente não foi salvo."
    );
    expect(customerErrorMessage(refusal("UNAUTHORIZED"), "restore")).toBe(
      "O cliente não foi restaurado."
    );
  });

  it("diz que o cliente não foi salvo quando a sessão acaba sem ação informada", () => {
    expect(customerErrorMessage(refusal("UNAUTHORIZED"))).toBe(
      "O cliente não foi salvo."
    );
  });

  it("pede para revisar os campos quando a escrita falha sem texto próprio, e a leitura da lista pede só nova tentativa", () => {
    for (const action of ["save", "archive", "restore", "anonymize"] as const) {
      expect(
        customerErrorMessage(refusal("INTERNAL_SERVER_ERROR"), action)
      ).toBe(
        "Não foi possível salvar o cliente. Revise os campos e tente novamente."
      );
    }
    expect(customerErrorMessage(refusal("ALGO_DESCONHECIDO"))).toBe(
      "Não foi possível salvar o cliente. Revise os campos e tente novamente."
    );
    expect(customerErrorMessage(refusal("INTERNAL_SERVER_ERROR"), "load")).toBe(
      "Não foi possível carregar os clientes. Tente novamente."
    );
  });

  it("diz o mesmo da conta sem acesso, do cliente que sumiu e dos dados que mudaram em qualquer ação", () => {
    expect(customerErrorMessage(refusal("FORBIDDEN"), "archive")).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(customerErrorMessage(refusal("NOT_FOUND"), "restore")).toBe(
      "O cliente não existe mais nesta loja."
    );
    expect(customerErrorMessage(refusal("CONFLICT"), "save")).toBe(
      "Os dados do cliente mudaram em outro lugar. O que você digitou foi mantido; confira e salve de novo."
    );
  });

  it("asks to check the name and the contact when the server refuses the form", () => {
    expect(customerErrorMessage(refusal("BAD_REQUEST"), "save")).toBe(
      "Confira o nome e informe ao menos um telefone ou um e-mail completo."
    );
  });

  it("separates the duplicate check that failed from the load", () => {
    expect(
      customerErrorMessage(refusal("SERVICE_UNAVAILABLE"), "duplicate-check")
    ).toBe(DUPLICATE_CHECK_FAILED);
    expect(customerErrorMessage(refusal("SERVICE_UNAVAILABLE"), "load")).toBe(
      "A lista de clientes está temporariamente indisponível. Tente novamente."
    );
  });

  it("a conferência de repetidos que falha sem texto próprio não diz para revisar os campos", () => {
    for (const error of [
      refusal("INTERNAL_SERVER_ERROR"),
      refusal("ALGO_DESCONHECIDO"),
      {},
      new TypeError("Failed to fetch"),
      Object.assign(new Error("signal timed out"), { name: "TimeoutError" }),
      { data: { reason: PLATFORM_CUT_REASON }, status: 502 },
    ]) {
      const message = customerErrorMessage(error, "duplicate-check");
      expect(message).toBe(DUPLICATE_CHECK_FAILED);
      expect(message).not.toContain("Revise os campos");
    }
  });

  it("na conferência de repetidos, a conta sem acesso e o contato inválido têm texto próprio, não o da conferência", () => {
    const forbidden = customerErrorMessage(
      refusal("FORBIDDEN"),
      "duplicate-check"
    );
    expect(forbidden).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(forbidden).not.toContain("repetidos");

    const badRequest = customerErrorMessage(
      refusal("BAD_REQUEST"),
      "duplicate-check"
    );
    expect(badRequest).toBe(
      "Confira o nome e informe ao menos um telefone ou um e-mail completo."
    );
    expect(badRequest).not.toContain("repetidos");
  });

  it("na conferência de repetidos, a sessão que acabou diz o que não aconteceu, não o texto da conferência", () => {
    const message = customerErrorMessage(
      refusal("UNAUTHORIZED"),
      "duplicate-check"
    );
    expect(message).toBe("Não foi possível conferir se o cliente já existe.");
    expect(message).not.toContain("repetidos");
  });

  it("na conferência de repetidos, CONFLICT e NOT_FOUND mantêm o texto de escrita", () => {
    // read-only call: the server does not raise these two, so this pins the
    // order of the branches and not a state the screen is expected to reach
    const conflict = customerErrorMessage(
      refusal("CONFLICT"),
      "duplicate-check"
    );
    expect(conflict).toBe(
      "Os dados do cliente mudaram em outro lugar. A lista foi atualizada."
    );
    expect(conflict).not.toContain("repetidos");

    const notFound = customerErrorMessage(
      refusal("NOT_FOUND"),
      "duplicate-check"
    );
    expect(notFound).toBe("O cliente não existe mais nesta loja.");
    expect(notFound).not.toContain("repetidos");
  });

  it("sends a customer with a command waiting to Pendências", () => {
    expect(
      customerErrorMessage(new Error("customer_has_pending_command"), "archive")
    ).toBe(
      "Este cliente já tem uma alteração ou um cadastro aguardando envio. Espere o envio ou resolva em Pendências."
    );
  });
});

describe("customerErrorMessage com o 503 de uma escrita", () => {
  const busy = {
    code: "SERVICE_UNAVAILABLE",
    data: { reason: "server_busy" },
  };

  it("salvar, arquivar, restaurar e anonimizar dizem que pode ter sido salvo", () => {
    for (const action of ["save", "archive", "restore", "anonymize"] as const) {
      const message = customerErrorMessage(busy, action);
      expect(message).toBe(
        "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
      );
      expect(message).not.toContain("Tente novamente");
      expect(customerErrorMessage(refusal("SERVICE_UNAVAILABLE"), action)).toBe(
        message
      );
    }
  });

  it("a lista e a conferência de repetidos são leituras e mantêm o texto de antes", () => {
    expect(customerErrorMessage(busy, "load")).toBe(
      "A lista de clientes está temporariamente indisponível. Tente novamente."
    );
    expect(customerErrorMessage(busy, "duplicate-check")).toBe(
      DUPLICATE_CHECK_FAILED
    );
  });

  it("um 503 com outro motivo, numa escrita, também diz que pode ter sido salvo, sem convidar a repetir", () => {
    for (const action of ["save", "archive", "restore", "anonymize"] as const) {
      const message = customerErrorMessage(
        { code: "SERVICE_UNAVAILABLE", data: { reason: "other" } },
        action
      );
      expect(message).toBe(
        "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir."
      );
      expect(message).not.toContain("Tente novamente");
    }
  });

  it("um 503 com outro motivo, na conferência de repetidos, mantém o texto da conferência", () => {
    expect(
      customerErrorMessage(
        { code: "SERVICE_UNAVAILABLE", data: { reason: "other" } },
        "duplicate-check"
      )
    ).toBe(DUPLICATE_CHECK_FAILED);
  });

  it("um 503 com outro motivo, na leitura da lista, mantém o texto das leituras", () => {
    expect(
      customerErrorMessage(
        { code: "SERVICE_UNAVAILABLE", data: { reason: "other" } },
        "load"
      )
    ).toBe(
      "A lista de clientes está temporariamente indisponível. Tente novamente."
    );
  });
});

describe("customerErrorMessage com a conexão cortada numa escrita", () => {
  const WRITES = ["save", "archive", "restore", "anonymize"] as const;
  const noAnswer = () => new TypeError("Failed to fetch");

  it("salvar, arquivar, restaurar e anonimizar dizem que não sabem se foi salvo, nunca pedem para revisar os campos", () => {
    for (const action of WRITES) {
      const message = customerErrorMessage(noAnswer(), action);
      expect(message).toBe(CHANGE_OUTCOME_UNKNOWN);
      expect(message).not.toContain("Revise os campos");
    }
    expect(customerErrorMessage(noAnswer())).toBe(CHANGE_OUTCOME_UNKNOWN);
  });

  it("vale para o corte por tempo e para a falta de resposta do Worker", () => {
    const timeout = Object.assign(new Error("timeout"), {
      name: "TimeoutError",
    });
    const noWorker = Object.assign(new Error("no_worker_answer_offline"), {
      name: "NoWorkerAnswerError",
    });
    expect(customerErrorMessage(timeout, "archive")).toBe(
      CHANGE_OUTCOME_UNKNOWN
    );
    expect(customerErrorMessage(noWorker, "save")).toBe(CHANGE_OUTCOME_UNKNOWN);
  });

  it("a conferência de repetidos mantém o texto dela e a leitura da lista diz que a conexão falhou", () => {
    expect(customerErrorMessage(noAnswer(), "duplicate-check")).toBe(
      DUPLICATE_CHECK_FAILED
    );
    expect(customerErrorMessage(noAnswer(), "load")).toBe(
      "Não foi possível carregar os clientes: a conexão falhou. Tente novamente."
    );
  });

  it("uma recusa do servidor continua com o texto dela", () => {
    expect(customerErrorMessage(refusal("BAD_REQUEST"), "save")).not.toBe(
      CHANGE_OUTCOME_UNKNOWN
    );
    expect(customerErrorMessage(refusal("CONFLICT"), "archive")).not.toBe(
      CHANGE_OUTCOME_UNKNOWN
    );
  });
});

describe("the search of the customers", () => {
  const people = [
    { email: "bia@exemplo.com", name: "Beatriz Souza", phone: "11987654321" },
    { email: null, name: "João Araújo", phone: "(21) 3000-1234" },
    { email: "loja2@exemplo.com", name: "Loja 2", phone: null },
  ];
  const names = (query: string) =>
    filterCustomers(people, query).map((person) => person.name);

  it("keeps everyone, in order, with no text", () => {
    expect(names("")).toEqual(["Beatriz Souza", "João Araújo", "Loja 2"]);
    expect(names("   ")).toHaveLength(3);
  });

  it("finds by name without accents or case", () => {
    expect(names("joao ARAUJO")).toEqual(["João Araújo"]);
    expect(names("souz")).toEqual(["Beatriz Souza"]);
  });

  it("finds by e-mail", () => {
    expect(names("BIA@")).toEqual(["Beatriz Souza"]);
    expect(names("exemplo.com")).toEqual(["Beatriz Souza", "Loja 2"]);
  });

  it("finds by phone with or without the marks, on either side", () => {
    expect(names("(11) 98765")).toEqual(["Beatriz Souza"]);
    expect(names("1198765")).toEqual(["Beatriz Souza"]);
    expect(names("3000-12")).toEqual(["João Araújo"]);
    expect(names("213000")).toEqual(["João Araújo"]);
    // pasted with the country code
    expect(names("+55 (11) 98765-4321")).toEqual(["Beatriz Souza"]);
    expect(names("5521 3000-1234")).toEqual(["João Araújo"]);
  });

  it("takes a typed +55 as the country code even for a partial phone", () => {
    expect(names("+55 11")).toEqual(["Beatriz Souza"]);
    expect(names("+55 (11) 9876")).toEqual(["Beatriz Souza"]);
    expect(names("+5511")).toEqual(["Beatriz Souza"]);
    expect(names("+55 21 30")).toEqual(["João Araújo"]);
    expect(names("+55")).toEqual([]);
  });

  it("keeps the 55 without the plus, which is also a real area code", () => {
    const withRs = [
      ...people,
      { email: null, name: "Gaúcho", phone: "55991234567" },
    ];
    const found = (query: string) =>
      filterCustomers(withRs, query).map((person) => person.name);
    expect(found("55 11")).toEqual([]);
    expect(found("55 99")).toEqual(["Gaúcho"]);
    expect(found("55")).toEqual(["Gaúcho"]);
  });

  it("reads a text with letters as a name, not as the digits of a phone", () => {
    expect(names("Loja 2")).toEqual(["Loja 2"]);
    expect(names("nada 1")).toEqual([]);
  });
});

describe("customerInitials", () => {
  it("takes the first letter of the first and of the last word, as the sales history does", () => {
    expect(customerInitials("Ana Lima")).toBe("AL");
    expect(
      customerInitials("Bruno Carvalho de Albuquerque Montenegro Filho")
    ).toBe("BF");
  });

  it("gives one letter to a one-word name and ignores the spaces around and between words", () => {
    expect(customerInitials("Madonna")).toBe("M");
    expect(customerInitials("  ana   lima  ")).toBe("AL");
  });

  it("upper-cases in Portuguese and keeps an accented or astral first letter whole", () => {
    expect(customerInitials("érica ávila")).toBe("ÉÁ");
    expect(customerInitials("𝒜na")).toBe("𝒜");
  });

  it("never leaves the circle empty: the anonymized name has letters and a blank name falls back to a mark", () => {
    expect(customerInitials("Cliente anonimizado")).toBe("CA");
    expect(customerInitials("")).toBe("?");
    expect(customerInitials("   ")).toBe("?");
  });
});
