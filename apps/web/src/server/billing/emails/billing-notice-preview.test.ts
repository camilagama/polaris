import { describe, expect, it } from "vitest";
import { billingNoticeContent } from "./billing-notice-email";
import type { BillingEmailStore } from "./content";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

// 31 Oct 2026 at 00:00 in São Paulo (UTC-3): the access covers up to 30 Oct, and 31 Oct is the first day without it
const ACCESS_ENDS_AT = new Date("2026-10-31T03:00:00.000Z");

describe("the preview line of the billing notices (the grey text next to the subject in the inbox)", () => {
  it("says a cancelled renewal in the trial keeps the trial until the last day covered", () => {
    const content = billingNoticeContent({
      accessEndsAt: ACCESS_ENDS_AT,
      kind: "renewal_cancelled",
      phase: "trial",
      store: STORE,
    });
    expect(content.preview).toBe(
      "Seu teste continua até 30 de outubro de 2026."
    );
  });

  it("says a cancelled renewal with the Pro paid keeps the Pro until the last day covered", () => {
    const content = billingNoticeContent({
      accessEndsAt: ACCESS_ENDS_AT,
      kind: "renewal_cancelled",
      phase: "pro",
      store: STORE,
    });
    expect(content.preview).toBe("Seu Pro continua até 30 de outubro de 2026.");
  });

  it("tells the owner who cancelled with the Pro paid to subscribe again from the day after the last covered day", () => {
    const content = billingNoticeContent({
      accessEndsAt: ACCESS_ENDS_AT,
      kind: "renewal_cancelled",
      phase: "pro",
      store: STORE,
    });
    expect(content.paragraphs.join("\n")).toContain(
      "Se mudar de ideia, dá para assinar de novo a partir de 31 de outubro de 2026."
    );
  });

  it("says in the preview that the Pro was not activated after the first charge failed, with the store name", () => {
    const content = billingNoticeContent({
      amount: "24.90",
      cycleMonths: 1,
      kind: "first_charge_failed",
      store: STORE,
    });
    expect(content.preview).toBe("O Pro não foi ativado na loja Loja Aurora.");
  });

  it("says in the preview that the Pro ended after the refund, with the store name", () => {
    const content = billingNoticeContent({
      amount: "24.90",
      kind: "refund_confirmed",
      store: STORE,
    });
    expect(content.preview).toBe("O Pro da loja Loja Aurora terminou.");
  });
});
