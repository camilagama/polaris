import { describe, expect, it } from "vitest";
import type { BillingEmailStore } from "./content";
import { refundConfirmedContent } from "./refund-confirmed";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

describe("a confirmação da devolução", () => {
  const content = refundConfirmedContent({ amount: "24.90", store: STORE });

  it("põe o valor devolvido no título, igual ao assunto", () => {
    expect(content.subject).toBe("Devolução do Polaris Pro: R$ 24,90");
    expect(content.heading).toBe(content.subject);
  });

  it("diz o valor e a loja, que o Pro terminou, que os dados ficam, o destino do dinheiro e como assinar de novo", () => {
    expect(content.paragraphs).toEqual([
      "Pedimos a devolução de R$ 24,90 do plano Pro da loja Loja Aurora. O Pro terminou agora e a loja está no plano Free. Seus dados e seu histórico ficam.",
      "O valor volta para o mesmo meio de pagamento, no prazo do banco ou da operadora do cartão.",
      "Para assinar de novo, abra Assinatura.",
    ]);
  });
});
