import { ANNUAL_RENEWAL_REMINDER_LEAD_DAYS } from "@polaris/domain/billing/notices";
import { ADAPTATION_DAYS } from "@polaris/domain/billing/operational-selection";
import { REFUND_WINDOW_DAYS } from "@polaris/domain/billing/plan-view";
import { describe, expect, it } from "vitest";
import { accessEndedContent } from "./access-ended";
import { annualRenewalReminderContent } from "./annual-renewal-reminder";
import { chargeReceiptContent } from "./charge-receipt";
import type { BillingEmailStore } from "./content";
import { trialChargeEveContent } from "./trial-charge-eve";
import { trialStartedContent } from "./trial-started";

const DAY_MS = 24 * 60 * 60 * 1000;

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

const REFUND_TEXT = `até ${REFUND_WINDOW_DAYS} dias`;

describe("prazos em dias dos e-mails de cobrança seguem as constantes do domínio", () => {
  it("o comprovante da primeira cobrança diz o prazo de desistência da constante", () => {
    const paidAt = new Date("2026-10-29T15:00:00.000Z");
    const content = chargeReceiptContent({
      amount: "24.90",
      method: "card",
      paidAt,
      periodEndsAt: new Date("2026-11-29T15:00:00.000Z"),
      refundUntil: new Date(paidAt.getTime() + REFUND_WINDOW_DAYS * DAY_MS),
      store: STORE,
    });

    expect(
      content.paragraphs.some((paragraph) => paragraph.includes(REFUND_TEXT))
    ).toBe(true);
  });

  it("a véspera da primeira cobrança diz o prazo de desistência da constante", () => {
    const content = trialChargeEveContent({
      amount: "24.90",
      cycleMonths: 1,
      firstChargeOn: "2026-10-29",
      method: "card",
      store: STORE,
    });

    expect(
      content.paragraphs.some((paragraph) => paragraph.includes(REFUND_TEXT))
    ).toBe(true);
  });

  it("o início com cobrança hoje e o início com teste grátis dizem o prazo de desistência da constante", () => {
    for (const today of ["2026-10-29", "2026-10-22"]) {
      const content = trialStartedContent({
        amount: "24.90",
        cycleMonths: 1,
        firstChargeOn: "2026-10-29",
        method: "card",
        store: STORE,
        today,
      });

      expect(
        content.paragraphs.some((paragraph) => paragraph.includes(REFUND_TEXT)),
        `today ${today}`
      ).toBe(true);
    }
  });

  it("o lembrete da renovação anual diz a antecedência da constante no assunto, na prévia e no corpo", () => {
    const content = annualRenewalReminderContent({
      amount: "249.00",
      chargeOn: "2027-10-29",
      method: "card",
      store: STORE,
    });
    const lead = `${ANNUAL_RENEWAL_REMINDER_LEAD_DAYS} dias`;

    expect(content.subject).toContain(lead);
    expect(content.preview).toContain(lead);
    expect(
      content.paragraphs.some((paragraph) => paragraph.includes(lead))
    ).toBe(true);
  });

  it("o fim do acesso acima do limite diz a janela de escolha da constante", () => {
    const endedAt = new Date("2026-10-29T15:00:00.000Z");
    const content = accessEndedContent({
      endedAt,
      overLimit: {
        chooseUntil: new Date(endedAt.getTime() + ADAPTATION_DAYS * DAY_MS),
        limit: 50,
        variants: 73,
      },
      store: STORE,
    });

    expect(
      content.paragraphs.some((paragraph) =>
        paragraph.includes(`próximos ${ADAPTATION_DAYS} dias`)
      )
    ).toBe(true);
  });
});
