import { describe, expect, it } from "vitest";
import { PLATFORM_CUT_REASON } from "./connection";
import {
  CHANGE_CUT_BY_SERVER,
  CHANGE_FAULT_UNKNOWN,
  commonOrInDoubtMessage,
  directWriteFaultMessage,
  legalAcceptanceMessage,
} from "./rpc-error";

const NO_ANSWER = new TypeError("Failed to fetch");

const LEGAL_REFUSAL = {
  code: "FORBIDDEN",
  data: { reason: "legal_acceptance_required" },
  status: 403,
};

describe("commonOrInDoubtMessage", () => {
  it("diz que a conexão falhou na leitura sem resposta", () => {
    expect(commonOrInDoubtMessage(NO_ANSWER, "as metas")).toBe(
      "Não foi possível carregar as metas: a conexão falhou. Tente novamente."
    );
  });

  it("diz que a escrita pode ter sido salva quando a resposta não veio", () => {
    expect(commonOrInDoubtMessage(NO_ANSWER, undefined)).toBe(
      CHANGE_FAULT_UNKNOWN
    );
  });

  it("diz a frase de uma escrita direta com um 5xx", () => {
    const fault = { code: "INTERNAL_SERVER_ERROR", status: 500 };
    expect(commonOrInDoubtMessage(fault, undefined)).toBe(
      directWriteFaultMessage(fault)
    );
    expect(commonOrInDoubtMessage(fault, undefined)).toBe(CHANGE_FAULT_UNKNOWN);
  });

  it("não toca no 5xx de uma leitura", () => {
    expect(
      commonOrInDoubtMessage(
        { code: "INTERNAL_SERVER_ERROR", status: 500 },
        "as metas"
      )
    ).toBeUndefined();
  });

  it("diz o aceite legal pendente de uma leitura com o assunto", () => {
    const message = commonOrInDoubtMessage(LEGAL_REFUSAL, "as metas");
    expect(message).toBe(legalAcceptanceMessage(LEGAL_REFUSAL, "as metas"));
    expect(message).toContain("as metas");
  });

  it("diz o corte da plataforma de uma escrita, não a dúvida geral", () => {
    const cut = {
      code: "SERVICE_UNAVAILABLE",
      data: { reason: PLATFORM_CUT_REASON },
      status: 503,
    };
    expect(commonOrInDoubtMessage(cut, undefined)).toBe(CHANGE_CUT_BY_SERVER);
  });

  it("não diz nada de um erro que a tela trata com os próprios códigos", () => {
    const conflict = { code: "CONFLICT", status: 409 };
    expect(commonOrInDoubtMessage(conflict, undefined)).toBeUndefined();
    expect(commonOrInDoubtMessage(conflict, "as metas")).toBeUndefined();
  });
});
