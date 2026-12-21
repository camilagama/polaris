import { describe, expect, it } from "vitest";
import {
  InvalidPrivacyStepError,
  normalizePrivacyRequest,
  normalizeScopeStep,
  PRIVACY_DATA_CATEGORIES,
} from "./privacy-case";

const now = new Date("2026-10-17T12:00:00.000Z");
const DAY_MS = 86_400_000;

describe("o pedido digitado com atraso", () => {
  it("aceita um pedido recebido há exatamente 365 dias e recusa 1 ms além", () => {
    const base = {
      channel: "email",
      requesterKind: "data_subject",
      requestType: "access",
    };
    const exact = new Date(now.getTime() - 365 * DAY_MS);
    expect(
      normalizePrivacyRequest({ ...base, receivedAt: exact }, now).receivedAt
    ).toEqual(exact);
    expect(() =>
      normalizePrivacyRequest(
        { ...base, receivedAt: new Date(exact.getTime() - 1) },
        now
      )
    ).toThrow(InvalidPrivacyStepError);
  });
});

describe("o escopo de um pedido de privacidade", () => {
  it("aceita todas as categorias de uma vez, na ordem dada", () => {
    expect(
      normalizeScopeStep({ categories: [...PRIVACY_DATA_CATEGORIES] })
    ).toEqual({
      categories: [...PRIVACY_DATA_CATEGORIES],
      subjectReference: null,
    });
  });
});
