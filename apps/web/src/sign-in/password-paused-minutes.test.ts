import { describe, expect, it } from "vitest";
import { changePausedText, pausedText } from "./password-texts";

describe("pausa de senha: minutos", () => {
  it("usa o singular com 1 minuto", () => {
    expect(pausedText(1)).toBe(
      "Muitas tentativas. Espere 1 minuto ou use Esqueci a senha."
    );
  });

  it("usa o plural com 15 minutos", () => {
    expect(pausedText(15)).toBe(
      "Muitas tentativas. Espere 15 minutos ou use Esqueci a senha."
    );
  });

  it("usa o singular na troca de senha com 1 minuto", () => {
    expect(changePausedText(1)).toBe(
      "Muitas tentativas. Espere 1 minuto. Não lembra a senha atual? Saia e use Esqueci a senha."
    );
  });
});
