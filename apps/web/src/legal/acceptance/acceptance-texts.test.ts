import { describe, expect, it } from "vitest";
import {
  ACCEPTANCE_CHECKBOX_MISSING,
  ACCEPTANCE_CONTINUE,
  ACCEPTANCE_DONE,
  ACCEPTANCE_GO_ON,
  ACCEPTANCE_LOADING,
  ACCEPTANCE_NOTICE,
  ACCEPTANCE_NOTICE_KEEPS_INPUT,
  ACCEPTANCE_OFFLINE,
  ACCEPTANCE_OPENING,
  ACCEPTANCE_OPENING_SCREEN,
  ACCEPTANCE_READ,
  ACCEPTANCE_READ_PRIVACY,
  ACCEPTANCE_READ_TERMS,
  ACCEPTANCE_SAVE_FAILED,
  ACCEPTANCE_SAVING,
  ACCEPTANCE_TITLE,
  ACCEPTANCE_VERSION_CHANGED,
  ACCEPTANCE_WHAT_CHANGED,
} from "./acceptance-texts";

describe("the acceptance screen and its notice", () => {
  it.each([
    ["the title", ACCEPTANCE_TITLE, "Termos de Uso e Política de Privacidade"],
    ["the button", ACCEPTANCE_CONTINUE, "Aceitar e continuar"],
    ["the save in course", ACCEPTANCE_SAVING, "Registrando o aceite…"],
    [
      "the box left unchecked",
      ACCEPTANCE_CHECKBOX_MISSING,
      "Marque a caixa para aceitar e continuar.",
    ],
    ["the load", ACCEPTANCE_LOADING, "Carregando os termos…"],
    [
      "a save that failed",
      ACCEPTANCE_SAVE_FAILED,
      "Não foi possível registrar o aceite. Tente novamente.",
    ],
    [
      "terms that changed with the screen open",
      ACCEPTANCE_VERSION_CHANGED,
      "Os termos mudaram enquanto esta tela estava aberta. Leia a versão nova e aceite de novo.",
    ],
    [
      "no connection",
      ACCEPTANCE_OFFLINE,
      "Sem conexão. O aceite precisa de conexão para ser registrado.",
    ],
    [
      "nothing left to accept",
      ACCEPTANCE_DONE,
      "Tudo certo: você já aceitou os termos em vigor.",
    ],
    ["the way into the app", ACCEPTANCE_GO_ON, "Abrir o Polaris"],
    ["the app opening", ACCEPTANCE_OPENING, "Abrindo o Polaris…"],
    ["what changed", ACCEPTANCE_WHAT_CHANGED, "O que mudou"],
    ["the link of a document", ACCEPTANCE_READ, "Ler"],
    [
      "the name of the terms link",
      ACCEPTANCE_READ_TERMS,
      "Ler os Termos de Uso",
    ],
    [
      "the name of the privacy link",
      ACCEPTANCE_READ_PRIVACY,
      "Ler a Política de Privacidade",
    ],
    [
      "the fixed notice, which says the stored work stays",
      ACCEPTANCE_NOTICE,
      "Para continuar usando o Polaris, leia e aceite os Termos de Uso e a Política de Privacidade. O trabalho guardado neste aparelho continua aqui, e o envio volta depois do aceite.",
    ],
    [
      "typed input when the acceptance opens in another tab",
      ACCEPTANCE_NOTICE_KEEPS_INPUT,
      "o que você digitou fica nesta aba",
    ],
    [
      "the app sent to the acceptance",
      ACCEPTANCE_OPENING_SCREEN,
      "Abrindo os termos para aceite…",
    ],
  ])("says the approved line for %s", (_case, text, line) => {
    expect(text).toBe(line);
  });
});
