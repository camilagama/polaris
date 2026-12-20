import { describe, expect, it } from "vitest";
import { billingNoticeContent } from "./billing-notice-email";
import type { BillingEmailStore } from "./content";
import { cycleText, subjectStore } from "./format";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

// 29 characters, and the 24th one is a space: the cut falls right after a word
const NAME_CUT_AFTER_A_SPACE = "Casa de Carnes do Zé da Praça";

describe("how often the plan is charged, in the words of the e-mail", () => {
  it("names each cycle on sale: monthly, every 6 months and yearly", () => {
    expect(cycleText(1)).toBe("por mês");
    expect(cycleText(6)).toBe("a cada 6 meses");
    expect(cycleText(12)).toBe("por ano");
  });

  it("tells the owner of a 6-month plan the first charge was tried every 6 months", () => {
    const content = billingNoticeContent({
      amount: "129.00",
      cycleMonths: 6,
      kind: "first_charge_failed",
      store: STORE,
    });
    expect(content.paragraphs[0]).toContain(
      "Tentamos cobrar R$ 129,00 a cada 6 meses no fim do teste da loja Loja Aurora"
    );
  });
});

describe("the store name cut to fit the subject", () => {
  it("leaves no space before the ellipsis when the cut falls right after a space", () => {
    expect(subjectStore(NAME_CUT_AFTER_A_SPACE)).toBe(
      "Casa de Carnes do Zé da…"
    );
  });

  it("writes the cut name without a gap before the ellipsis in the subject of the notice", () => {
    const content = billingNoticeContent({
      accessEndsAt: new Date("2026-11-01T15:00:00.000Z"),
      kind: "renewal_failed",
      milestone: "d3",
      store: { ...STORE, name: NAME_CUT_AFTER_A_SPACE },
      today: "2026-10-29",
    });
    expect(content.subject).toBe(
      "Faltam 4 dias de Pro na loja Casa de Carnes do Zé da…"
    );
  });
});
