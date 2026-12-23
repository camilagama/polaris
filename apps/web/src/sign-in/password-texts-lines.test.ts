import { describe, expect, it } from "vitest";
import {
  CHANGE_NO_PASSWORD,
  CHANGE_RECENT_REQUIRED,
  CHANGE_SUPPORT,
  CONFIRM_EXPIRED,
  changeCancelLabel,
  failureText,
  newPasswordText,
  RESET_DONE,
  RESET_UNCONFIRMED,
  UNLOCK_INVALID,
} from "./password-texts";

describe("the line under a new password that was refused", () => {
  it.each([
    ["too_long", "A senha pode ter no máximo 128 caracteres."],
    ["missing_lowercase", "Inclua pelo menos 1 letra minúscula."],
    [
      "invalid_characters",
      "A senha tem um caractere que não pode ser usado. Troque esse caractere.",
    ],
  ] as const)("names the problem %s", (problem, line) => {
    expect(newPasswordText(problem)).toBe(line);
  });
});

describe("the line of a refused form", () => {
  it("says the challenge failed, not that it could not load", () => {
    expect(failureText("challenge", "sign-in")).toBe(
      "Não foi possível confirmar que você é uma pessoa. Tente novamente."
    );
  });

  it("says 'entrar' only where the person was signing in", () => {
    expect(failureText("unavailable", "sign-in")).toBe(
      "Não foi possível entrar agora. Tente novamente em instantes."
    );
    expect(failureText("unavailable", "other")).toBe(
      "Não foi possível agora. Tente novamente em instantes."
    );
  });

  it("says too many tries, not that the service is down, at the limit of a form that sends no e-mail", () => {
    expect(failureText("limit", "sign-in")).toBe(
      "Muitas tentativas em pouco tempo. Espere alguns minutos e tente novamente."
    );
  });
});

describe("the password screens", () => {
  it("name where Cancelar goes back to", () => {
    expect(changeCancelLabel("Conta")).toBe("Cancelar e voltar para Conta");
  });

  it.each([
    [
      "the expired confirmation link",
      CONFIRM_EXPIRED,
      "Este link venceu. Peça outro.",
    ],
    [
      "a new password that got no answer",
      RESET_UNCONFIRMED,
      "Não deu para confirmar. A senha nova pode já estar valendo: tente entrar com ela.",
    ],
    [
      "a used unlock link",
      UNLOCK_INVALID,
      "Link vencido ou já usado. Espere a pausa acabar ou use Esqueci a senha.",
    ],
    [
      "what changing the password does to the other devices",
      CHANGE_SUPPORT,
      "Ao trocar, os outros aparelhos saem da sua conta. Este aparelho continua.",
    ],
    [
      "an account with no password",
      CHANGE_NO_PASSWORD,
      "Conta do Google: não há senha para trocar.",
    ],
    [
      "the password that was reset",
      RESET_DONE,
      "Senha trocada. Entre com a nova senha.",
    ],
    [
      "a session too old to change the password",
      CHANGE_RECENT_REQUIRED,
      "Por segurança, entre de novo para trocar a senha.",
    ],
  ])("say the approved line for %s", (_case, text, line) => {
    expect(text).toBe(line);
  });
});
