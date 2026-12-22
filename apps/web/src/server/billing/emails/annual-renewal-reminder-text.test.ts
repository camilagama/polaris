import { describe, expect, it } from "vitest";
import { annualRenewalReminderContent } from "./annual-renewal-reminder";
import type { BillingEmailStore } from "./content";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

function reminder() {
  return annualRenewalReminderContent({
    amount: "199.00",
    chargeOn: "2027-10-29",
    method: "card",
    store: STORE,
  });
}

describe("o aviso da renovação anual", () => {
  it("põe o valor no assunto e no título", () => {
    const content = reminder();

    expect(content.subject).toBe(
      "Em 7 dias o Polaris Pro será renovado: R$ 199,00"
    );
    expect(content.heading).toBe(content.subject);
  });

  it("diz a loja, o valor, o dia e o meio da cobrança, e como cancelar", () => {
    const content = reminder();

    expect(content.paragraphs).toEqual([
      "Em 7 dias, 29 de outubro de 2027, fazemos a renovação anual do Pro da loja Loja Aurora: R$ 199,00 por ano, no cartão que você cadastrou.",
      "Quer continuar? Não precisa fazer nada. Quer parar? Cancele a renovação em Assinatura antes disso e nada será cobrado.",
    ]);
  });
});
