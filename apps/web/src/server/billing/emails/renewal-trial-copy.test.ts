import { describe, expect, it } from "vitest";
import type { BillingEmailStore } from "./content";
import { renewalCancelledContent } from "./renewal-cancelled";
import { renewalFailedContent } from "./renewal-failed";
import { trialChargeEveContent } from "./trial-charge-eve";
import { trialStartedContent } from "./trial-started";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

const ENDS_AT = new Date("2026-11-20T15:00:00.000Z");
const AFTER =
  "Depois dessa data a loja volta ao plano Free e seus dados ficam. Abra Assinatura para ver o que fazer.";

describe("o assunto e o título do e-mail de renovação cancelada (E7)", () => {
  it.each(["trial", "pro"] as const)(
    "dizem o mesmo texto aprovado na fase %s",
    (phase) => {
      const content = renewalCancelledContent({
        accessEndsAt: ENDS_AT,
        phase,
        store: STORE,
      });

      expect(content.subject).toBe("A renovação do Polaris Pro foi cancelada");
      expect(content.heading).toBe("A renovação do Polaris Pro foi cancelada");
    }
  );
});

describe("o e-mail de renovação que falhou (E-C2) diz o que a loja precisa saber em cada aviso", () => {
  it("d0: título e assunto dizem que o pagamento não foi confirmado, a prévia diz até quando o Pro vai e o fecho manda abrir Assinatura", () => {
    const content = renewalFailedContent({
      accessEndsAt: ENDS_AT,
      amount: "24.90",
      method: "card",
      milestone: "d0",
      store: STORE,
    });

    expect(content.subject).toBe(
      "O pagamento do Polaris Pro não foi confirmado"
    );
    expect(content.heading).toBe(
      "O pagamento do Polaris Pro não foi confirmado"
    );
    expect(content.preview).toBe(
      "Seu Pro continua ativo até 20 de novembro de 2026."
    );
    expect(content.paragraphs[1]).toBe(AFTER);
  });

  it("d3: a prévia diz até quando o Pro vai e o fecho manda abrir Assinatura", () => {
    const content = renewalFailedContent({
      accessEndsAt: ENDS_AT,
      milestone: "d3",
      store: STORE,
      today: "2026-11-17",
    });

    expect(content.preview).toBe("Seu Pro vai até 20 de novembro de 2026.");
    expect(content.paragraphs[1]).toBe(AFTER);
  });

  it("o dia antes do fim: título, texto e prévia dizem que o Pro termina amanhã, com a data", () => {
    const content = renewalFailedContent({
      accessEndsAt: ENDS_AT,
      milestone: "dlast",
      store: STORE,
      today: "2026-11-19",
    });

    expect(content.heading).toBe("Amanhã o Pro da loja Loja Aurora termina");
    expect(content.paragraphs[0]).toBe(
      "O pagamento da renovação não foi confirmado e o seu Pro termina amanhã, 20 de novembro de 2026."
    );
    expect(content.preview).toBe(
      "Seu Pro termina amanhã, 20 de novembro de 2026."
    );
  });
});

describe("o e-mail da véspera da primeira cobrança (E-B)", () => {
  const content = trialChargeEveContent({
    amount: "24.90",
    cycleMonths: 1,
    firstChargeOn: "2026-10-29",
    method: "card",
    store: STORE,
  });

  it("diz a loja, o valor e o ciclo da cobrança", () => {
    expect(content.paragraphs[0]).toBe(
      "Amanhã, 29 de outubro de 2026, fazemos a primeira cobrança do Pro da loja Loja Aurora: R$ 24,90 por mês, no cartão que você cadastrou."
    );
  });

  it("diz como parar e que, parando, nada será cobrado", () => {
    expect(content.paragraphs[1]).toBe(
      "Quer continuar? Não precisa fazer nada. Quer parar? Cancele a renovação em Assinatura antes disso e nada será cobrado."
    );
  });
});

describe("o e-mail do início do teste (E-A) promete que cancelar antes da cobrança não cobra nada", () => {
  const base = {
    amount: "24.90",
    cycleMonths: 1 as const,
    firstChargeOn: "2026-10-29",
    method: "card" as const,
    store: STORE,
  };

  it.each([
    ["com cobrança hoje", "2026-10-29", "antes da cobrança: nada é cobrado."],
    ["com teste grátis", "2026-10-22", "antes dessa data: nada é cobrado."],
  ])("%s", (_name, today, promise) => {
    const [paragraph] = trialStartedContent({ ...base, today }).paragraphs;

    expect(paragraph).toContain(`cancele a renovação em Assinatura ${promise}`);
  });
});
