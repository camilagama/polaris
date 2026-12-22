import { describe, expect, it } from "vitest";
import type { BillingEmailStore } from "./content";
import { firstChargeFailedContent } from "./first-charge-failed";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

describe("o aviso de que a primeira cobrança do teste falhou", () => {
  const content = firstChargeFailedContent({
    amount: "24.90",
    cycleMonths: 1,
    store: STORE,
  });

  it("mantém o assunto e o título aprovados", () => {
    expect(content.subject).toBe(
      "Não conseguimos cobrar o teste do Polaris Pro"
    );
    expect(content.heading).toBe(
      "Não conseguimos cobrar o teste do Polaris Pro"
    );
  });

  it("diz que o Pro não foi ativado, que os dados e o histórico ficam e o que muda no Free", () => {
    expect(content.paragraphs).toEqual([
      "Tentamos cobrar R$ 24,90 por mês no fim do teste da loja Loja Aurora e o pagamento não foi confirmado. O Pro não foi ativado e a loja está no plano Free.",
      "Seus dados e seu histórico continuam aqui. O que muda no Free: o catálogo público sai do ar, o uso sem conexão desliga e as metas acima de 1 ficam pausadas.",
      "Para assinar o Pro, abra Assinatura. O teste grátis vale uma vez por pessoa, então a próxima assinatura é cobrada no mesmo dia.",
    ]);
  });
});
