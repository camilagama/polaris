import { describe, expect, it } from "vitest";
import {
  type BillingEmailStore,
  FREE_CHANGED,
  FREE_CHANGES,
  openSubscription,
} from "./content";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

describe("o botão e as frases comuns dos e-mails de cobrança", () => {
  it("leva à tela da assinatura com o rótulo aprovado", () => {
    expect(openSubscription(STORE)).toEqual({
      label: "Abrir a assinatura",
      url: "https://dash.exemplo.app/subscription",
    });
  });

  it("diz no presente o que muda no Free, com as metas acima de 1 pausadas", () => {
    expect(FREE_CHANGES).toBe(
      "o catálogo público sai do ar, o uso sem conexão desliga e as metas acima de 1 ficam pausadas"
    );
  });

  it("diz no passado o que mudou no Free, com as metas acima de 1 pausadas", () => {
    expect(FREE_CHANGED).toBe(
      "o catálogo público saiu do ar, o uso sem conexão desligou e as metas acima de 1 ficam pausadas"
    );
  });
});
