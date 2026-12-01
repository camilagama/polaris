import { describe, expect, it } from "vitest";
import { customerErrorMessage } from "./customers-model";

const NOT_ACCEPTED_ON_LOAD =
  "Não foi possível carregar os clientes: falta aceitar os Termos de Uso e a Política de Privacidade.";
const NOT_ACCEPTED_ON_WRITE =
  "Não foi feito: falta aceitar os Termos de Uso e a Política de Privacidade.";
const LIST_UNAVAILABLE =
  "A lista de clientes está temporariamente indisponível. Tente novamente.";
const WRITE_UNCONFIRMED =
  "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir.";
const WRITE_CUT_BY_SERVER =
  "O servidor está ocupado e não confirmou. Pode ter sido salvo: confira em alguns minutos antes de repetir.";
const DUPLICATE_CHECK_FAILED =
  "Não foi possível verificar possíveis clientes repetidos. Tente novamente antes de salvar.";

const failure = (code: string, reason: string, status: number) =>
  Object.assign(new Error(reason), { code, data: { reason }, status });

const legalAcceptance = failure("FORBIDDEN", "legal_acceptance_required", 403);
const serverBusy = failure("SERVICE_UNAVAILABLE", "server_busy", 503);
const platformCut = failure("SERVICE_UNAVAILABLE", "platform_cut", 503);

describe("customerErrorMessage: the same failure on the list and on a write", () => {
  it("says the legal acceptance is missing as a failed load on the list and as a change not made on every write", () => {
    expect(customerErrorMessage(legalAcceptance, "load")).toBe(
      NOT_ACCEPTED_ON_LOAD
    );
    for (const action of ["save", "archive", "duplicate-check"] as const) {
      expect(customerErrorMessage(legalAcceptance, action)).toBe(
        NOT_ACCEPTED_ON_WRITE
      );
    }
  });

  it("says the list is unavailable on a 503 server_busy, and that a write may have been saved", () => {
    expect(customerErrorMessage(serverBusy, "load")).toBe(LIST_UNAVAILABLE);
    expect(customerErrorMessage(serverBusy, "save")).toBe(WRITE_UNCONFIRMED);
    expect(customerErrorMessage(serverBusy, "archive")).toBe(WRITE_UNCONFIRMED);
    expect(customerErrorMessage(serverBusy, "duplicate-check")).toBe(
      DUPLICATE_CHECK_FAILED
    );
  });

  it("says a write the platform cut may have been saved, and never says so of the list or of the duplicate check", () => {
    expect(customerErrorMessage(platformCut, "save")).toBe(WRITE_CUT_BY_SERVER);
    expect(customerErrorMessage(platformCut, "archive")).toBe(
      WRITE_CUT_BY_SERVER
    );
    expect(customerErrorMessage(platformCut, "load")).toBe(LIST_UNAVAILABLE);
    expect(customerErrorMessage(platformCut, "duplicate-check")).toBe(
      DUPLICATE_CHECK_FAILED
    );
  });
});
