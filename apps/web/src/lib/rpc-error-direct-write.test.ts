import { describe, expect, it } from "vitest";
import { PLATFORM_CUT_REASON } from "./connection";
import {
  CHANGE_CUT_BY_SERVER,
  CHANGE_FAULT_UNKNOWN,
  commonFailureMessage,
  directWriteFaultMessage,
  isDirectWriteInDoubt,
  legalAcceptanceWriteMessage,
} from "./rpc-error";

const SERVER_FAULTS = [
  { code: "INTERNAL_SERVER_ERROR", status: 500 },
  { code: "BAD_GATEWAY", status: 502 },
  { code: "SERVICE_UNAVAILABLE", status: 503 },
  { code: "GATEWAY_TIMEOUT", status: 504 },
] as const;

const directWrite = { directWrite: true };

describe("commonFailureMessage de uma escrita direta", () => {
  it.each(SERVER_FAULTS)(
    "diz que pode ter sido salva com o $status",
    (fault) => {
      expect(commonFailureMessage(fault, undefined, directWrite)).toBe(
        CHANGE_FAULT_UNKNOWN
      );
    }
  );

  it.each(SERVER_FAULTS)(
    "diz o mesmo com o $status e um motivo próprio do servidor",
    (fault) => {
      const error = { ...fault, data: { reason: "billing_not_configured" } };
      expect(commonFailureMessage(error, undefined, directWrite)).toBe(
        CHANGE_FAULT_UNKNOWN
      );
    }
  );

  it("mantém o 503 sem status, do Worker ou sem motivo", () => {
    expect(
      commonFailureMessage(
        { code: "SERVICE_UNAVAILABLE", data: { reason: "server_busy" } },
        undefined,
        directWrite
      )
    ).toBe(CHANGE_FAULT_UNKNOWN);
    expect(
      commonFailureMessage(
        { code: "SERVICE_UNAVAILABLE" },
        undefined,
        directWrite
      )
    ).toBe(CHANGE_FAULT_UNKNOWN);
  });

  it.each(SERVER_FAULTS)(
    "dá o corte da plataforma antes, com o $status",
    (fault) => {
      const cut = { ...fault, data: { reason: PLATFORM_CUT_REASON } };
      expect(commonFailureMessage(cut, undefined, directWrite)).toBe(
        CHANGE_CUT_BY_SERVER
      );
    }
  );

  it("dá o texto do aceite legal antes, mesmo com status 5xx", () => {
    const refusal = {
      code: "FORBIDDEN",
      data: { reason: "legal_acceptance_required" },
      status: 403,
    };
    expect(commonFailureMessage(refusal, undefined, directWrite)).toBe(
      legalAcceptanceWriteMessage
    );
    expect(
      commonFailureMessage({ ...refusal, status: 500 }, undefined, directWrite)
    ).toBe(legalAcceptanceWriteMessage);
  });

  it.each([400, 401, 403, 404, 409, 429])("não diz nada do %i", (status) => {
    expect(
      commonFailureMessage({ code: "CONFLICT", status }, undefined, directWrite)
    ).toBeUndefined();
  });

  it("não diz nada de um erro sem status nem código", () => {
    expect(
      commonFailureMessage(new Error("boom"), undefined, directWrite)
    ).toBeUndefined();
    expect(commonFailureMessage(null, undefined, directWrite)).toBeUndefined();
  });
});

describe("commonFailureMessage de uma leitura ou sem directWrite", () => {
  it.each(SERVER_FAULTS)("não toca no $status de uma leitura", (fault) => {
    expect(
      commonFailureMessage(fault, "os produtos", directWrite)
    ).toBeUndefined();
    expect(commonFailureMessage(fault, "os produtos")).toBeUndefined();
  });

  it.each(SERVER_FAULTS)("não toca no $status sem directWrite", (fault) => {
    expect(commonFailureMessage(fault)).toBeUndefined();
    expect(commonFailureMessage(fault, undefined, {})).toBeUndefined();
    expect(
      commonFailureMessage(fault, undefined, { directWrite: false })
    ).toBeUndefined();
  });

  it("segue dando o corte da plataforma a uma escrita sem directWrite", () => {
    const cut = {
      code: "SERVICE_UNAVAILABLE",
      data: { reason: PLATFORM_CUT_REASON },
      status: 503,
    };
    expect(commonFailureMessage(cut)).toBe(CHANGE_CUT_BY_SERVER);
  });
});

describe("directWriteFaultMessage", () => {
  it("diz a dúvida de qualquer 5xx e de um 503 só com o código, e de mais nada", () => {
    for (const fault of SERVER_FAULTS) {
      expect(directWriteFaultMessage(fault)).toBe(CHANGE_FAULT_UNKNOWN);
    }
    expect(directWriteFaultMessage({ code: "SERVICE_UNAVAILABLE" })).toBe(
      CHANGE_FAULT_UNKNOWN
    );
    expect(
      directWriteFaultMessage({ code: "FORBIDDEN", status: 403 })
    ).toBeUndefined();
    expect(
      directWriteFaultMessage(new TypeError("Failed to fetch"))
    ).toBeUndefined();
  });
});

describe("isDirectWriteInDoubt", () => {
  const cut = (status: number) => ({
    code: "INTERNAL_SERVER_ERROR",
    data: { reason: PLATFORM_CUT_REASON },
    status,
  });

  it.each([
    ["sem resposta", new TypeError("Failed to fetch")],
    ["500", { code: "INTERNAL_SERVER_ERROR", status: 500 }],
    ["502", { code: "BAD_GATEWAY", status: 502 }],
    ["503", { code: "SERVICE_UNAVAILABLE", status: 503 }],
    ["504", { code: "GATEWAY_TIMEOUT", status: 504 }],
    ["só o código 503, sem status", { code: "SERVICE_UNAVAILABLE" }],
    [
      "o código 503 com motivo próprio e sem status",
      {
        code: "SERVICE_UNAVAILABLE",
        data: { reason: "billing_not_configured" },
      },
    ],
    ["o corte da plataforma", cut(503)],
  ])("é dúvida: %s", (_name, error) => {
    expect(isDirectWriteInDoubt(error)).toBe(true);
  });

  it.each([
    ["409", { code: "CONFLICT", status: 409 }],
    ["403", { code: "FORBIDDEN", status: 403 }],
    ["400", { code: "BAD_REQUEST", status: 400 }],
    ["um erro sem status nem código", new Error("boom")],
    ["null", null],
  ])("não é dúvida: %s", (_name, error) => {
    expect(isDirectWriteInDoubt(error)).toBe(false);
  });
});
