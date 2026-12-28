import {
  PASSWORD_MAX_CHARACTERS,
  PASSWORD_MIN_CHARACTERS,
  type PasswordRequirement,
  type PasswordStrength,
} from "@polaris/domain/auth/password-rules";
import { countText } from "../lib/count-text";
import type {
  CommonFailure,
  EmailProblem,
  NewPasswordProblem,
} from "./password-model";
import { SIGN_IN_LIMIT, SIGN_IN_UNAVAILABLE } from "./sign-in-texts";

/**
 * Every line of the password screens (corte da tela de entrada, "Textos para o lojista", and the review of
 * the e-mails: the lock is "pausamos a entrada", the same word as the unlock e-mail). No code, no status,
 * no reason the server gave (AC-76).
 */
export const EMAIL_LABEL = "E-mail";
export const PASSWORD_LABEL = "Senha";
export const NEW_PASSWORD_LABEL = "Nova senha";
export const CURRENT_PASSWORD_LABEL = "Senha atual";
export const SHOW_PASSWORD = "Mostrar";
export const HIDE_PASSWORD = "Ocultar";
export const SHOW_PASSWORD_LABEL = "Mostrar senha";
export const HIDE_PASSWORD_LABEL = "Ocultar senha";

export const OR_SEPARATOR = "ou";
export const SIGN_IN_BUTTON = "Entrar";
export const SIGN_IN_BUTTON_PENDING = "Entrando…";
export const FORGOT_PASSWORD_LINK = "Esqueci a senha";
export const CREATE_ACCOUNT_LINK = "Criar conta";
export const NO_ACCOUNT = "Não tem conta?";
export const BACK_TO_SIGN_IN = "Voltar para a entrada";
export const GO_TO_SIGN_IN = "Entrar";

export const EMAIL_REQUIRED = "Digite seu e-mail.";
export const EMAIL_INVALID =
  "Digite um e-mail completo, como nome@exemplo.com.";
export const PASSWORD_REQUIRED = "Digite a senha.";
export const INCORRECT_CREDENTIALS = "E-mail ou senha incorretos.";
/** The button name is glued with no-break spaces so the line never splits it ("o Google." alone) at 360 px. */
export const GOOGLE_ACCOUNT_HELP =
  "Conta do Google? Use Continuar\u00a0com\u00a0o\u00a0Google.";

/** The list under a new password (sign-up, reset, change): each rule, then the hint that is never required. */
export const PASSWORD_REQUIREMENTS_LABEL = "Requisitos da senha";
export const PASSWORD_REQUIREMENT_TEXTS = {
  length: `Pelo menos ${PASSWORD_MIN_CHARACTERS} caracteres`,
  lowercase: "Pelo menos 1 letra minúscula",
  number: "Pelo menos 1 número",
  uppercase: "Pelo menos 1 letra maiúscula",
} satisfies Record<PasswordRequirement, string>;
export const PASSWORD_SPECIAL_HINT = "Um caractere especial (recomendado)";
/** Read after each item by a screen reader, for the ✓ and ✗ that are drawn only. */
export const REQUIREMENT_MET = "atendido";
export const REQUIREMENT_UNMET = "não atendido";
export const PASSWORD_STRENGTH_TEXTS = {
  0: "Digite uma senha",
  1: "Senha fraca",
  2: "Senha fraca",
  3: "Senha média",
  4: "Senha forte",
} satisfies Record<PasswordStrength, string>;

export const PASSWORD_TOO_SHORT = `Use pelo menos ${PASSWORD_MIN_CHARACTERS} caracteres.`;
export const PASSWORD_MISSING_NUMBER = "Inclua pelo menos 1 número.";
export const PASSWORD_MISSING_UPPERCASE =
  "Inclua pelo menos 1 letra maiúscula.";
export const PASSWORD_MISSING_LOWERCASE =
  "Inclua pelo menos 1 letra minúscula.";
export const PASSWORD_TOO_LONG = `A senha pode ter no máximo ${PASSWORD_MAX_CHARACTERS} caracteres.`;
export const PASSWORD_INVALID_CHARACTERS =
  "A senha tem um caractere que não pode ser usado. Troque esse caractere.";

export const CHALLENGE_CHECKING = "Confirmando que você é uma pessoa…";
/** Above the widget, when it asks the person for an action (text of the cut). */
export const CHALLENGE_INTERACTIVE = "Confirme que você é uma pessoa.";
export const CHALLENGE_FAILED =
  "Não foi possível confirmar que você é uma pessoa. Tente novamente.";
/** One instruction with the two ways out (v5.2). */
export const CHALLENGE_BLOCKED =
  "Não deu para carregar a confirmação. Recarregue a página ou libere este site no bloqueador de anúncios.";
/** `/redefinir-senha`: a reload would lose the link (the token lives in memory only), so it never says "recarregue". */
export const CHALLENGE_BLOCKED_LINK =
  "Não deu para carregar a confirmação. Libere este site no bloqueador de anúncios e abra o link de novo.";

export const UNAVAILABLE =
  "Não foi possível agora. Tente novamente em instantes.";
export const TOO_MANY_TRIES = SIGN_IN_LIMIT;
export const TOO_MANY_EMAILS = "Muitos pedidos. Espere alguns minutos.";
export const PAGE_LOADING = "Carregando…";
export const PAGE_UNAVAILABLE = "Não foi possível abrir esta página.";
export const TRY_AGAIN = "Tentar novamente";
export const TRYING_AGAIN = "Tentando novamente…";

const minutesText = (minutes: number) =>
  countText(minutes, "minuto", "minutos");

/**
 * The lock of the e-mail (AC-62, V4), v5.2: the minutes rounded up, and neutral, the same whether the e-mail
 * has an account or not. The button "Entrar" off already shows that it comes back with the end of the pause.
 */
export function pausedText(minutes: number): string {
  return `Muitas tentativas. Espere ${minutesText(minutes)} ou use Esqueci a senha.`;
}

/** The same lock seen from "Trocar senha": the person is inside, there is no "Esqueci a senha" on this screen. */
export function changePausedText(minutes: number): string {
  return `Muitas tentativas. Espere ${minutesText(minutes)}. Não lembra a senha atual? Saia e use Esqueci a senha.`;
}

export const SIGN_UP_TITLE = "Criar conta";
export const SIGN_UP_PAGE_TITLE = "Criar conta";
export const SIGN_UP_SUPPORT =
  "Crie a conta e, em seguida, dê um nome à sua loja.";
export const SIGN_UP_BUTTON = "Criar conta";
export const SIGN_UP_BUTTON_PENDING = "Criando a conta…";
export const SIGN_UP_OFFLINE = "Sem conexão. Conecte-se para criar a conta.";
export const ACCEPT_PREFIX = "Li e aceito os";
export const ACCEPT_AND = "e a";
export const ACCEPT_REQUIRED = "Marque o aceite para criar a conta.";
export const HAVE_ACCOUNT = "Já tem conta?";

export const CONFIRM_TITLE = "Confirme seu e-mail";
export const CONFIRM_PAGE_TITLE = "Confirmar e-mail";
/** Neutral on purpose: an e-mail of "you already have an account" has no confirmation link. */
export function confirmSentText(email: string | null): string {
  return `Enviamos um e-mail para ${email ?? "o seu e-mail"}. Siga as instruções nele.`;
}
export const CONFIRM_NOT_ARRIVED = "Não chegou?";
export const RESEND_BUTTON = "Reenviar e-mail";
export const RESEND_BUTTON_PENDING = "Reenviando…";
/** Always the same, whichever address: the server may not have sent it (cap of 72 h, limit) and answers alike with or without an account (AC-49). */
export const RESENT =
  "Se esse e-mail precisar de confirmação, enviamos outro. Veja o spam.";
export const CONFIRM_CHECKING = "Confirmando o e-mail…";
export const CONFIRM_DONE_TITLE = "E-mail confirmado";
export const CONFIRM_DONE = "Agora é só entrar.";
export const CONFIRM_EXPIRED = "Este link venceu. Peça outro.";
export const CONFIRM_INVALID = "Este link não funciona mais. Peça outro.";
export const CONFIRM_NO_LINK =
  "Toque no link que enviamos por e-mail. Venceu? Peça outro aqui.";

export const FORGOT_TITLE = "Esqueci a senha";
export const FORGOT_SUPPORT =
  "Se o e-mail tiver conta, enviamos um link de 1 hora para criar outra senha.";
export const FORGOT_BUTTON = "Enviar link";
export const FORGOT_BUTTON_PENDING = "Enviando…";
export const FORGOT_OFFLINE = "Sem conexão. Conecte-se para receber o link.";
export const FORGOT_SENT_TITLE = "Veja seu e-mail";
/** The address between the two halves is the one the person typed, so the typo shows where it was made; the answer is the same with or without an account (AC-49). */
export const FORGOT_SENT_BEFORE = "Se";
export const FORGOT_SENT_AFTER =
  "tiver conta, enviamos um link de 1 hora para criar outra senha. Veja também o spam.";
export function forgotSentText(email: string): string {
  return `${FORGOT_SENT_BEFORE} ${email} ${FORGOT_SENT_AFTER}`;
}
export const FORGOT_USE_OTHER_EMAIL = "Usar outro e-mail";

export const RESET_TITLE = "Nova senha";
export const RESET_PAGE_TITLE = "Nova senha";
export const RESET_BUTTON = "Trocar senha";
export const RESET_BUTTON_PENDING = "Trocando…";
export const RESET_OFFLINE = "Sem conexão. Conecte-se para trocar a senha.";
export const RESET_DONE = "Senha trocada. Entre com a nova senha.";
export const RESET_LINK_INVALID =
  "Este link venceu ou já foi usado. Peça outro.";
/** The write got no answer or a 5xx: the new password may already be the one in force, so the line says to sign in with it. */
export const RESET_UNCONFIRMED =
  "Não deu para confirmar. A senha nova pode já estar valendo: tente entrar com ela.";
export const RESET_LINK_GONE_AFTER_DOUBT =
  "Este link não vale mais. A senha nova pode já estar valendo: tente entrar com ela.";
export const RESET_NO_LINK =
  "Toque no link que enviamos por e-mail. Venceu? Peça outro.";
export const ASK_NEW_LINK = "Pedir outro link";

export const UNLOCK_TITLE = "Liberar a entrada";
export const UNLOCK_PAGE_TITLE = "Liberar a entrada";
export const UNLOCK_CHECKING = "Liberando a entrada…";
export const UNLOCK_DONE = "Entrada liberada. Você já pode entrar.";
export const UNLOCK_INVALID =
  "Link vencido ou já usado. Espere a pausa acabar ou use Esqueci a senha.";
export const UNLOCK_NO_LINK =
  "Toque no link que enviamos por e-mail ou espere a pausa acabar.";

export const CHANGE_TITLE = "Trocar senha";
export const CHANGE_SUPPORT =
  "Ao trocar, os outros aparelhos saem da sua conta. Este aparelho continua.";
export const CHANGE_BUTTON = "Trocar senha";
export const CHANGE_BUTTON_PENDING = "Trocando…";
export const CHANGE_DONE =
  "Senha trocada. Os outros aparelhos saíram da sua conta.";
export const CHANGE_UNCONFIRMED =
  "Não deu para confirmar. A senha nova pode já estar valendo.";
export const CURRENT_PASSWORD_WRONG = "A senha atual não confere.";
export const CHANGE_RECENT_REQUIRED =
  "Por segurança, entre de novo para trocar a senha.";
export const CHANGE_NO_PASSWORD = "Conta do Google: não há senha para trocar.";
export const CHANGE_CANCEL = "Cancelar";
export const changeCancelLabel = (destination: string) =>
  `Cancelar e voltar para ${destination}`;
export const CHANGE_RECENT_BUTTON = "Entrar de novo";

/** The line of a refusal every form shares; the forms that send an e-mail say "e-mails demais" for the limit. */
export function failureText(
  failure: "blocked" | CommonFailure,
  form: "email" | "other" | "reset" | "sign-in" | "sign-up"
): string {
  switch (failure) {
    case "blocked":
      // `/redefinir-senha` never says reload: the link would be lost
      return form === "reset" ? CHALLENGE_BLOCKED_LINK : CHALLENGE_BLOCKED;
    case "challenge":
      return CHALLENGE_FAILED;
    case "limit":
      return form === "email" || form === "sign-up"
        ? TOO_MANY_EMAILS
        : TOO_MANY_TRIES;
    default:
      return form === "sign-in" ? SIGN_IN_UNAVAILABLE : UNAVAILABLE;
  }
}

export function newPasswordText(problem: NewPasswordProblem): string {
  switch (problem) {
    case "invalid_characters":
      return PASSWORD_INVALID_CHARACTERS;
    case "missing_lowercase":
      return PASSWORD_MISSING_LOWERCASE;
    case "missing_number":
      return PASSWORD_MISSING_NUMBER;
    case "missing_uppercase":
      return PASSWORD_MISSING_UPPERCASE;
    case "too_long":
      return PASSWORD_TOO_LONG;
    default:
      return PASSWORD_TOO_SHORT;
  }
}

export function emailText(problem: EmailProblem | null): string | null {
  if (problem === null) {
    return null;
  }
  return problem === "required" ? EMAIL_REQUIRED : EMAIL_INVALID;
}

export const CONFIRM_PENDING_SIGN_IN =
  "Este e-mail ainda não foi confirmado. Toque no link que enviamos quando a conta foi criada. Se ele venceu ou não chegou, peça outro.";
