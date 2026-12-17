import { describe, expect, it } from "vitest";
import { CHANGE_FAULT_UNKNOWN, CHANGE_OUTCOME_UNKNOWN } from "../lib/rpc-error";
import { type CustomerFailure, customerErrorMessage } from "./customers-model";

const WRITES: ReadonlyArray<CustomerFailure | undefined> = [
  "save",
  "archive",
  "restore",
  "anonymize",
  undefined,
];
const SERVER_FAULTS = [500, 502, 504] as const;
const SAVE_FAILED =
  "Não foi possível salvar o cliente. Revise os campos e tente novamente.";

describe("a customer write the server answered with a 5xx", () => {
  for (const action of WRITES) {
    for (const status of SERVER_FAULTS) {
      it(`${action ?? "no action"} with ${status} may have been saved`, () => {
        expect(customerErrorMessage({ code: "INTERNAL", status }, action)).toBe(
          CHANGE_FAULT_UNKNOWN
        );
      });
    }
  }

  it("a connection that dropped keeps its own sentence", () => {
    for (const action of WRITES) {
      expect(
        customerErrorMessage(new TypeError("Failed to fetch"), action)
      ).toBe(CHANGE_OUTCOME_UNKNOWN);
    }
  });

  it("a 5xx of a read or of the duplicate check keeps today's sentence", () => {
    expect(customerErrorMessage({ status: 500 }, "load")).toBe(
      "Não foi possível carregar os clientes. Tente novamente."
    );
    expect(customerErrorMessage({ status: 502 }, "duplicate-check")).toBe(
      "Não foi possível verificar possíveis clientes repetidos. Tente novamente antes de salvar."
    );
  });

  it("a 4xx and an error with a code only keep the sentence they have", () => {
    expect(customerErrorMessage({ status: 400 }, "save")).toBe(SAVE_FAILED);
    expect(customerErrorMessage({ status: 422 }, "archive")).toBe(SAVE_FAILED);
    expect(
      customerErrorMessage({ code: "INTERNAL_SERVER_ERROR" }, "save")
    ).toBe(SAVE_FAILED);
    expect(customerErrorMessage({ code: "BAD_REQUEST" }, "save")).toBe(
      "Confira o nome e informe ao menos um telefone ou um e-mail completo."
    );
    expect(
      customerErrorMessage({ code: "NOT_FOUND", status: 404 }, "save")
    ).toBe("O cliente não existe mais nesta loja.");
  });
});
