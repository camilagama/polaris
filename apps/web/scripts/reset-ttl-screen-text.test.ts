import { describe, expect, it } from "vitest";
import { PASSWORD_RESET_TTL_SECONDS } from "../src/server/auth/session-policy";
import {
  FORGOT_SENT_AFTER,
  FORGOT_SUPPORT,
  forgotSentText,
} from "../src/sign-in/password-texts";

const SECONDS_PER_HOUR = 60 * 60;

function lifetimeText(seconds: number): string {
  const hours = seconds / SECONDS_PER_HOUR;
  return hours === 1 ? "1 hora" : `${hours} horas`;
}

describe("reset link lifetime in the forgot-password texts", () => {
  const lifetime = lifetimeText(PASSWORD_RESET_TTL_SECONDS);

  it("keeps the lifetime a whole number of hours, as the texts say it", () => {
    expect(PASSWORD_RESET_TTL_SECONDS % SECONDS_PER_HOUR).toBe(0);
  });

  it("states the lifetime the server enforces in the support line", () => {
    expect(FORGOT_SUPPORT).toBe(
      `Se o e-mail tiver conta, enviamos um link de ${lifetime} para criar outra senha.`
    );
  });

  it("states the lifetime the server enforces after the sent address", () => {
    expect(FORGOT_SENT_AFTER).toBe(
      `tiver conta, enviamos um link de ${lifetime} para criar outra senha. Veja também o spam.`
    );
    expect(forgotSentText("ana@loja.com")).toContain(
      `enviamos um link de ${lifetime} para`
    );
  });
});
