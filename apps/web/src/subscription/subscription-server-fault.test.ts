import { describe, expect, it } from "vitest";
import { commandRefusal } from "./subscription-commands-model";
import { checkoutRefusal } from "./subscription-model";

const CANCEL_TEXT =
  "Não deu para confirmar o cancelamento. Ele pode ter sido feito: toque em Atualizar para ver o plano antes de tentar novamente.";
const REFUND_TEXT =
  "Não deu para confirmar o pedido de reembolso. Ele pode ter sido feito: toque em Atualizar para ver o plano antes de tentar novamente.";
const OVERDUE_TEXT =
  "Não conseguimos abrir a página de pagamento agora. Nada foi cobrado. Tente novamente em alguns minutos.";
const CHECKOUT_UNCONFIRMED_TEXT =
  "Não deu para confirmar se a página de pagamento foi aberta. Nada foi cobrado: toque em Atualizar e tente novamente.";
const COMMAND_GENERIC_TEXT =
  "Não foi possível concluir o pedido agora. Atualize e tente novamente.";
const CHECKOUT_GENERIC_TEXT =
  "Não foi possível começar a assinatura agora. Atualize e tente novamente.";

const SERVER_STATUSES = [500, 502, 504] as const;

const CODE_OF_STATUS: Record<number, string> = {
  500: "INTERNAL_SERVER_ERROR",
  502: "BAD_GATEWAY",
  504: "GATEWAY_TIMEOUT",
};

function fault(
  status: number,
  reason?: string,
  code = CODE_OF_STATUS[status] ?? "INTERNAL_SERVER_ERROR"
) {
  return {
    code,
    data: reason === undefined ? undefined : { reason },
    status,
  };
}

describe("commandRefusal: um 5xx do servidor deixa o pedido em dúvida", () => {
  const cases = SERVER_STATUSES.flatMap((status) => [
    [`${status} sem motivo`, fault(status)] as const,
    [
      `${status} com motivo desconhecido`,
      fault(status, "motivo_que_nao_existe"),
    ] as const,
  ]);

  it.each(cases)("cancel, %s", (_label, error) => {
    expect(commandRefusal("cancel", error)).toEqual({
      reread: true,
      retry: false,
      text: CANCEL_TEXT,
    });
  });

  it.each(cases)("refund, %s", (_label, error) => {
    expect(commandRefusal("refund", error)).toEqual({
      reread: true,
      retry: false,
      text: REFUND_TEXT,
    });
  });

  it.each(cases)("overdue, %s", (_label, error) => {
    expect(commandRefusal("overdue", error)).toEqual({
      reread: false,
      retry: true,
      text: OVERDUE_TEXT,
    });
  });

  it.each(SERVER_STATUSES)(
    "um motivo com texto próprio mantém o texto dele com status %i",
    (status) => {
      expect(
        commandRefusal("cancel", fault(status, "billing_audit_unavailable"))
      ).toEqual({
        reread: false,
        retry: true,
        text: "Não conseguimos confirmar o pedido. Tente novamente: ele não é feito duas vezes.",
      });
      expect(
        commandRefusal("refund", fault(status, "nothing_to_refund")).text
      ).toContain("Não há valor a reembolsar");
    }
  );

  it("um erro só com code, sem status, e um CONFLICT desconhecido mantêm a frase de hoje", () => {
    const generic = { reread: true, retry: false, text: COMMAND_GENERIC_TEXT };
    expect(commandRefusal("cancel", { code: "INTERNAL_SERVER_ERROR" })).toEqual(
      generic
    );
    expect(
      commandRefusal("refund", {
        code: "CONFLICT",
        data: { reason: "outro" },
        status: 409,
      })
    ).toEqual(generic);
    expect(commandRefusal("cancel", { code: "CONFLICT", status: 409 })).toEqual(
      generic
    );
  });

  it("um BAD_REQUEST continua pedindo para mudar o motivo, mesmo com status 5xx", () => {
    expect(
      commandRefusal("cancel", { code: "BAD_REQUEST", status: 400 }).text
    ).toContain("O motivo tem caracteres");
    expect(
      commandRefusal("cancel", fault(500, undefined, "BAD_REQUEST")).text
    ).toContain("O motivo tem caracteres");
  });
});

describe("checkoutRefusal: um 5xx do servidor deixa a página de pagamento em dúvida", () => {
  it.each(SERVER_STATUSES)("assinar com status %i, sem motivo", (status) => {
    expect(checkoutRefusal(fault(status))).toEqual({
      reread: true,
      retry: true,
      text: CHECKOUT_UNCONFIRMED_TEXT,
    });
  });

  it.each(SERVER_STATUSES)(
    "assinar com status %i e motivo desconhecido",
    (status) => {
      expect(checkoutRefusal(fault(status, "motivo_que_nao_existe"))).toEqual({
        reread: true,
        retry: true,
        text: CHECKOUT_UNCONFIRMED_TEXT,
      });
    }
  );

  it.each(SERVER_STATUSES)(
    "motivos com texto próprio mantêm o texto com status %i",
    (status) => {
      expect(
        checkoutRefusal(fault(status, "previous_checkout_unverified")).text
      ).toContain("o pagamento que você começou antes");
      expect(
        checkoutRefusal(fault(status, "previous_renewal_cancel_unverified"))
          .text
      ).toContain("A assinatura nova não começou");
    }
  );

  it("um erro só com code, sem status, e um CONFLICT desconhecido mantêm a frase de hoje", () => {
    const generic = { reread: true, retry: false, text: CHECKOUT_GENERIC_TEXT };
    expect(checkoutRefusal({ code: "INTERNAL_SERVER_ERROR" })).toEqual(generic);
    expect(
      checkoutRefusal({
        code: "CONFLICT",
        data: { reason: "outro" },
        status: 409,
      })
    ).toEqual(generic);
  });
});
