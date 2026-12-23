import { describe, expect, it } from "vitest";
import {
  GOOGLE_BUTTON_PENDING,
  GOOGLE_ERROR,
  GOOGLE_ERROR_HELP,
  GOOGLE_NOT_OFFERED,
  GOOGLE_RETRY,
  RECENT_LOGIN_REASON,
  SESSION_ENDED_REASON,
  SIGN_IN_BACK_ONLINE,
  SIGN_IN_CHECKING,
  SIGN_IN_ENTERING,
  SIGN_IN_LIMIT,
  SIGN_IN_OFFLINE,
  SIGN_IN_PAGE_TITLE,
  SIGN_IN_UNAVAILABLE,
} from "./sign-in-texts";

describe("the sign-in screen", () => {
  it.each([
    ["the page title", SIGN_IN_PAGE_TITLE, "Entrar"],
    [
      "the reason of an ended session",
      SESSION_ENDED_REASON,
      "Sua sessão acabou. Entre de novo para continuar.",
    ],
    [
      "the reason of a sensitive action",
      RECENT_LOGIN_REASON,
      "Por segurança, entre de novo para confirmar que é você.",
    ],
    [
      "the Google button while it opens",
      GOOGLE_BUTTON_PENDING,
      "Abrindo o Google…",
    ],
    ["the retry button", GOOGLE_RETRY, "Tentar novamente"],
    ["the wait after signing in", SIGN_IN_ENTERING, "Entrando…"],
    [
      "the wait for an open session",
      SIGN_IN_CHECKING,
      "Verificando se você já entrou…",
    ],
    [
      "a Google failure",
      GOOGLE_ERROR,
      "Não foi possível entrar com o Google. Tente novamente.",
    ],
    [
      "the help after a cancel at Google",
      GOOGLE_ERROR_HELP,
      "Se você cancelou no Google, toque em Continuar com o Google para tentar outra vez.",
    ],
    [
      "too many tries",
      SIGN_IN_LIMIT,
      "Muitas tentativas em pouco tempo. Espere alguns minutos e tente novamente.",
    ],
    [
      "a service that is down",
      SIGN_IN_UNAVAILABLE,
      "Não foi possível entrar agora. Tente novamente em instantes.",
    ],
    [
      "Google not offered",
      GOOGLE_NOT_OFFERED,
      "A entrada com o Google não está disponível agora. Tente novamente em instantes.",
    ],
    ["no connection", SIGN_IN_OFFLINE, "Sem conexão. Conecte-se para entrar."],
    [
      "the connection back",
      SIGN_IN_BACK_ONLINE,
      "Conexão de volta. Você já pode entrar.",
    ],
  ])("says the approved line for %s", (_case, text, line) => {
    expect(text).toBe(line);
  });
});
