import { describe, expect, it } from "vitest";
import { type ClosedStore, phaseLines } from "./closed-store-model";

const NOW = Date.parse("2027-01-18T03:00:00.000Z");

const STORE: ClosedStore = {
  canRecover: false,
  deletableFrom: "2027-01-18T03:00:00.000Z",
  deletionDate: "2027-01-18",
  exportOpenUntil: "2027-01-18T03:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja de Teste",
  phase: "closing",
  recoverUntil: "2026-11-19T12:00:00.000Z",
  renewal: "not_handled",
  requestedAt: "2026-10-20T12:00:00.000Z",
  timezone: "America/Sao_Paulo",
};

const DELETABLE_SENTENCE =
  "Os dados desta loja podem ser apagados a qualquer momento a partir de 18 de janeiro de 2027.";
const COPY_OVER_SENTENCE =
  "O prazo para pedir uma cópia dos dados terminou em 18 de janeiro de 2027, 00:00 (horário da sua loja). Depois de apagados, os dados não podem ser recuperados.";

describe("the copy deadline has passed on the device clock while the server still says the phase is not deletable", () => {
  it.each(["closing", "closed", "deletion_scheduled"] as const)(
    "says in phase %s that the data can be deleted and the copy time is over",
    (phase) => {
      expect(phaseLines({ ...STORE, phase }, NOW)).toEqual([
        DELETABLE_SENTENCE,
        COPY_OVER_SENTENCE,
      ]);
    }
  );

  it.each(["closing", "closed", "deletion_scheduled"] as const)(
    "does not say it in phase %s one millisecond before the copy deadline",
    (phase) => {
      const lines = phaseLines({ ...STORE, phase }, NOW - 1);
      expect(lines).not.toContain(DELETABLE_SENTENCE);
      expect(lines).not.toContain(COPY_OVER_SENTENCE);
    }
  );
});
