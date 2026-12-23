import { describe, expect, it } from "vitest";
import {
  DISMISS_RECORD,
  DISMISS_RULES,
  NOTICE_REFUSED_GENERIC,
  NOTICE_UNKNOWN,
  REISSUE_RECORD,
  refusalText,
} from "./closure-notice-words";

describe("what the closure notice section says around an act", () => {
  it.each([
    [
      "what a dismissal needs",
      DISMISS_RULES,
      "Só vale sob um pedido de exclusão aceito por inteiro, feito pelo dono da loja (ou, se a conta do dono foi apagada, por quem pede), e o motivo precisa bater com o que o sistema registrou: o servidor recusa o que não bate.",
    ],
    [
      "what a reissue leaves in the audit",
      REISSUE_RECORD,
      "O ato fica na auditoria, com o seu e-mail e o atendimento.",
    ],
    [
      "what a dismissal leaves in the audit",
      DISMISS_RECORD,
      "O ato fica na auditoria, com o seu e-mail, o atendimento e o motivo escolhido.",
    ],
    [
      "to read again when the outcome is unknown",
      NOTICE_UNKNOWN,
      "Não deu para confirmar se o ato foi registrado. Releia o atendimento antes de tentar de novo.",
    ],
    [
      "that nothing was done in a refusal without a name",
      NOTICE_REFUSED_GENERIC,
      "O ato não foi aceito no estado atual da loja e do atendimento. Nada foi feito.",
    ],
  ])("says %s", (_, said, sentence) => {
    expect(said).toBe(sentence);
  });
});

describe("why the server refused a reissue or a dismissal", () => {
  it.each([
    [
      "closure_notice_delivered",
      "O aviso de 7 dias deste encerramento já foi entregue ou dispensado: não há o que reemitir nem dispensar.",
    ],
    [
      "closure_notice_no_owner",
      "A loja não tem dono ativo para receber o aviso. Se ninguém pode ser avisado, dispense o aviso.",
    ],
    [
      "closure_notice_not_due",
      "O aviso de 7 dias deste encerramento ainda não venceu: não há o que reemitir nem dispensar.",
    ],
    [
      "closure_notice_not_refused",
      "O motivo não bate com o que o sistema registrou: o provedor de e-mail não recusou o aviso para o dono atual, ou ainda há um aviso esperando envio.",
    ],
    [
      "closure_notice_not_unverified",
      "O motivo não bate com o que o sistema registrou: nenhuma tentativa de envio encontrou o e-mail do dono sem verificação.",
    ],
    [
      "closure_notice_owner_present",
      "O motivo não bate com o que o sistema registrou: a loja ainda tem dono ativo.",
    ],
    [
      "closure_notice_owner_verified",
      "O motivo não bate com o que o sistema registrou: o dono já verificou o e-mail depois da última tentativa de envio.",
    ],
    [
      "closure_notice_pending",
      "Há um aviso deste encerramento esperando envio. Espere o envio.",
    ],
    [
      "organization_mismatch",
      "A loja deste aviso não é a loja deste atendimento.",
    ],
    [
      "privacy_requester_not_owner",
      "Este pedido de exclusão não foi feito pelo dono da loja.",
    ],
  ])("says %s in words", (code, sentence) => {
    expect(refusalText(code)).toBe(sentence);
  });
});
