import { describe, expect, it } from "vitest";
import {
  type ClosedStore,
  panelDates,
  phaseLines,
  undoOpen,
} from "./closed-store-model";

const STORE: ClosedStore = {
  canRecover: true,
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
const END = Date.parse(STORE.recoverUntil);
const OVER_SENTENCE =
  "O prazo para desfazer acabou. Não dá mais para reabrir esta loja.";

describe("the very moment the undo window ends", () => {
  it("closes the button and the date line together: 'prazo encerrado', not a blank", () => {
    expect(undoOpen(STORE, END - 1)).toBe(true);
    expect(undoOpen(STORE, END)).toBe(false);
    expect(panelDates(STORE, END)[1]?.left).toBe("prazo encerrado");
    expect(panelDates(STORE, END - 1)[1]?.left).not.toBe("prazo encerrado");
  });

  it("says in the sentences that the time is over, as the button already does", () => {
    expect(phaseLines(STORE, END)[0]).toBe(OVER_SENTENCE);
    expect(phaseLines(STORE, END - 1)).not.toContain(OVER_SENTENCE);
  });

  it("keeps a closing the server says cannot be undone without the 'over' sentence until the end", () => {
    const refused = { ...STORE, canRecover: false };
    expect(panelDates(refused, END - 1)[1]?.left).toBe("");
    expect(phaseLines(refused, END - 1)).not.toContain(OVER_SENTENCE);
    expect(phaseLines(refused, END)[0]).toBe(OVER_SENTENCE);
    expect(panelDates(refused, END)[1]?.left).toBe("prazo encerrado");
  });
});
