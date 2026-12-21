import { describe, expect, it } from "vitest";
import { discardBody, discardOpen, queueView } from "./closed-queue-model";
import type { ClosedStore } from "./closed-store-model";

const STORE: ClosedStore = {
  canRecover: false,
  deletableFrom: "2027-01-18T03:00:00.000Z",
  deletionDate: "2027-01-18",
  exportOpenUntil: "2027-01-18T03:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  phase: "closing",
  recoverUntil: "2026-11-19T12:00:00.000Z",
  renewal: "not_handled",
  requestedAt: "2026-10-20T12:00:00.000Z",
  timezone: "America/Sao_Paulo",
};

describe("fase encerrando com o desfazer já encerrado pelo servidor", () => {
  it("abre o descarte: a palavra do servidor de que não dá mais para desfazer vale na fase closing", () => {
    expect(discardOpen(STORE)).toBe(true);
  });

  it("o cartão fala do que não volta, não da janela de desfazer", () => {
    const view = queueView(
      {
        counts: { pending: 2, rejected: 0, sending: 0 },
        kind: "counted",
        kinds: { others: 2, registers: 0, sales: 0 },
      },
      STORE
    );
    expect(view).toMatchObject({
      kind: "after",
      text: expect.stringContaining("esta loja não volta"),
      total: 2,
    });
  });
});

describe("texto do descarte sem nenhum tipo contado", () => {
  it("diz só alterações deste aparelho", () => {
    expect(discardBody({ others: 0, registers: 0, sales: 0 })).toContain(
      "o que será descartado: alterações deste aparelho."
    );
  });
});
