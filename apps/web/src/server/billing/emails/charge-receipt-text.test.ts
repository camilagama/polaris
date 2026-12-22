import { describe, expect, it } from "vitest";
import { chargeReceiptContent } from "./charge-receipt";
import type { BillingEmailStore } from "./content";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

// 22:30 of the 29th in São Paulo, already the 30th in UTC; the period ends at the
// first instant of the 30th in São Paulo, so its last covered day is the 29th
const PAID_AT = new Date("2026-10-30T01:30:00.000Z");
const PERIOD_ENDS_AT = new Date("2026-11-30T03:00:00.000Z");
// the last second of the 5th in São Paulo, already the 6th in UTC
const REFUND_UNTIL = new Date("2026-11-06T02:59:59.000Z");

function receipt(refundUntil: Date | null) {
  return chargeReceiptContent({
    amount: "24.90",
    method: "card",
    paidAt: PAID_AT,
    periodEndsAt: PERIOD_ENDS_AT,
    refundUntil,
    store: STORE,
  });
}

describe("o comprovante de pagamento no calendário da loja", () => {
  it("diz que o Pro está pago até o último dia coberto, não o dia em que o período vira", () => {
    const content = receipt(REFUND_UNTIL);

    expect(content.paragraphs[0]).toBe(
      "Recebemos R$ 24,90 do plano Pro da loja Loja Aurora, pelo cartão, em 29 de outubro de 2026. Seu Pro está pago até 29 de novembro de 2026."
    );
    expect(content.preview).toBe(
      "Seu Pro está pago até 29 de novembro de 2026."
    );
  });

  it("escreve o último dia da desistência no calendário da loja, não em UTC", () => {
    const content = receipt(REFUND_UNTIL);

    expect(content.paragraphs[1]).toBe(
      "Você pode desistir em até 7 dias depois desta cobrança, até 5 de novembro de 2026, e receber o valor de volta: abra Assinatura."
    );
  });

  it("traz as três linhas do comprovante: valor, dia do pagamento e loja", () => {
    const content = receipt(null);

    expect(content.summary).toEqual([
      { label: "Valor", value: "R$ 24,90" },
      { label: "Data", value: "29 de outubro de 2026" },
      { label: "Loja", value: "Loja Aurora" },
    ]);
  });

  it("mantém o assunto e o título aprovados", () => {
    const content = receipt(null);

    expect(content.subject).toBe("Recebemos o pagamento do Polaris Pro");
    expect(content.heading).toBe("Recebemos o pagamento do Polaris Pro");
  });
});
