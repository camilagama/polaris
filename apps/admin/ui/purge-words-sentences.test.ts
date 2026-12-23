import { describe, expect, it } from "vitest";
import {
  CANCEL_EFFECT,
  HOLD_RULE,
  HOLD_STOPS_PURGE,
  holdEffectText,
  PURGE_NOT_NOW,
  purgeRefusalText,
  RELEASE_EFFECT,
  SERVER_CHECKS,
} from "./purge-words";

describe("what the purge and legal hold tab says before an act", () => {
  it.each([
    [
      "that scheduling erases nothing yet",
      PURGE_NOT_NOW,
      "Agendar não apaga agora: o apagamento roda depois, no ciclo do apagamento, e o servidor confere de novo cada condição antes de apagar.",
    ],
    [
      "what the server checks, with the 90 days",
      SERVER_CHECKS,
      "O Admin não devolve a data do encerramento nem a situação da renovação no provedor: o servidor confere os 90 dias do encerramento, a renovação cancelada e a leitura da cobrança ao agendar, e a recusa diz qual falta.",
    ],
    [
      "that a legal hold stops the purge",
      HOLD_STOPS_PURGE,
      "Com trava legal vigente, o apagamento não é agendado nem roda, nem o automático.",
    ],
    [
      "that a cancelled purge does not run",
      CANCEL_EFFECT,
      "A loja encerrada não será apagada neste ciclo.",
    ],
    [
      "the rule of a hold's review date",
      HOLD_RULE,
      "A data de revisão é obrigatória, no futuro e em até 366 dias; o servidor a confere. Na data, a trava continua valendo e passa a “pendente de revisão”. A trava não tem texto livre: o motivo é o do atendimento.",
    ],
    [
      "that releasing a hold erases nothing by itself",
      RELEASE_EFFECT,
      "A loja volta a poder ser apagada pelas regras normais, se os demais requisitos do apagamento forem cumpridos.",
    ],
    [
      "until when a new hold is reviewed",
      holdEffectText("10/03/2027"),
      "A loja não pode ser apagada enquanto a trava valer. Em 10/03/2027, a trava continua valendo e passa a “pendente de revisão”.",
    ],
  ])("says %s", (_, said, sentence) => {
    expect(said).toBe(sentence);
  });
});

describe("why a purge or hold command was refused", () => {
  it.each([
    [
      "case_not_open",
      "Este atendimento está fechado: apagamento e trava legal precisam de um atendimento aberto. Nada foi feito.",
    ],
    [
      "closure_period_not_elapsed",
      "A loja foi encerrada há menos de 90 dias: o apagamento só pode ser agendado depois desse prazo, para o dono poder ler e exportar os dados. Nada foi feito.",
    ],
    [
      "invalid_review_at",
      "A data de revisão não foi aceita: ela precisa ser no futuro e em até 366 dias. Nada foi feito.",
    ],
    [
      "organization_not_closed",
      "A loja não está encerrada (está ativa, suspensa ou ainda em encerramento). Nada foi feito.",
    ],
    [
      "purge_already_done",
      "O apagamento já aconteceu. Isso não pode ser desfeito.",
    ],
    [
      "purge_in_progress",
      "O apagamento está em execução agora. Não dá para cancelar enquanto ele roda; espere até 15 minutos e releia o atendimento.",
    ],
    [
      "purge_storage_touched",
      "O apagamento já começou a apagar arquivos do armazenamento. Isso não pode ser desfeito, e o agendamento não pode mais ser cancelado.",
    ],
    [
      "renewal_alive",
      "A renovação da assinatura ainda não foi cancelada no provedor: o apagamento espera o cancelamento. Nada foi feito.",
    ],
    [
      "tenant_access_active",
      "Há um acesso temporário do Admin vigente nesta loja: encerre-o no atendimento de suporte antes. Nada foi feito.",
    ],
  ])("says %s in words", (code, sentence) => {
    expect(purgeRefusalText(code)).toBe(sentence);
  });
});
