import { describe, expect, it } from "vitest";
import { RECENT_LOGIN_MINUTES } from "../offline/runtime/devices-model";
import { UNDO_FRESH_SESSION_TEXT } from "../organization/closed-store-model";
import { CLOSE_FRESH_SESSION_TEXT } from "../organization/closure-model";
import { FRESH_SESSION_TEXT } from "./data-export-model";

describe("textos da sessão recente", () => {
  it.each([
    [
      "encerrar a loja",
      CLOSE_FRESH_SESSION_TEXT,
      "Por segurança, para encerrar a loja é preciso ter entrado há menos de 15 minutos. Saia, entre de novo e encerre a loja. Nada foi encerrado.",
    ],
    [
      "desfazer o encerramento",
      UNDO_FRESH_SESSION_TEXT,
      "Por segurança, para desfazer o encerramento é preciso ter entrado há menos de 15 minutos. Saia, entre de novo e desfaça o encerramento. Nada foi alterado.",
    ],
    [
      "pedir a cópia",
      FRESH_SESSION_TEXT,
      "Por segurança, para pedir a cópia é preciso ter entrado no Polaris há menos de 15 minutos. Saia, entre de novo e peça a cópia.",
    ],
  ])(
    "%s diz o prazo da sessão recente e mantém a frase",
    (_name, text, literal) => {
      expect(text).toContain(`${RECENT_LOGIN_MINUTES} minutos`);
      expect(text).toBe(literal);
    }
  );
});
