import { describe, expect, it } from "vitest";
import { createDom } from "./dom";
import { buttonRow, EFFECT_LINES, type EffectKey } from "./effect-lines";
import { FakeDocument, type FakeElement } from "./test-dom";

describe("the sentence of effect read before the click", () => {
  it.each<[EffectKey, string]>([
    [
      "accessGrant",
      "Você vê os clientes da loja com dados escondidos, só neste atendimento. Dá para encerrar antes do prazo.",
    ],
    [
      "accessInUse",
      "Ver clientes mostra a lista escondida. Encerrar acesso agora a tira da tela; dá para dar outro acesso depois.",
    ],
    [
      "accessReadOnly",
      "Ver clientes mostra a lista escondida e cada leitura fica na auditoria. Dá para ler de novo até o prazo.",
    ],
    [
      "cancelRenewal",
      "A renovação é cancelada no provedor e o acesso já pago segue até o fim do período. Aqui não dá para desfazer.",
    ],
    [
      "dismissNotice",
      "A dispensa conta como entregue e o apagamento ainda espera 7 dias. Não dá para desfazer.",
    ],
    [
      "holdPlace",
      "A loja não é apagada enquanto a trava valer. Dá para tirar a trava depois.",
    ],
    [
      "holdPlaced",
      "Mudar a data só adia a revisão da trava. Liberar deixa a loja apagável. Dá para pôr a trava de novo.",
    ],
    [
      "internalMark",
      "A loja sai do funil de ativação. Dá para desmarcar e ela volta ao funil.",
    ],
    [
      "purgeSchedule",
      "Agendar não apaga agora: roda no próximo ciclo. Dá para cancelar enquanto o apagamento não começar.",
    ],
    [
      "stepActions",
      "Registra o que foi feito pelas ações da loja, sem alterar dado. Não dá para desfazer nem repetir.",
    ],
    [
      "stepResolve",
      "Resolver fecha o atendimento e revoga os acessos temporários. Não dá para desfazer: ele não reabre.",
    ],
    [
      "suspend",
      "A loja deixa de abrir para os usuários; os dados ficam. Dá para reativar a loja depois.",
    ],
  ])("of %s says what happens", (key, sentence) => {
    expect(EFFECT_LINES[key]).toBe(sentence);
  });
});

describe("the row of an action's buttons", () => {
  it("is the row the panels' style lays out", () => {
    const dom = createDom(new FakeDocument() as unknown as Document);

    const row = buttonRow(dom, dom.el("button")) as unknown as FakeElement;

    expect(row.getAttribute("class")).toBe("button-row");
  });
});
