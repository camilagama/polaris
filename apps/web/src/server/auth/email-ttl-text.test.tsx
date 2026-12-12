import { render } from "react-email";
import { describe, expect, it } from "vitest";
import { EmailVerificationEmail, PasswordResetEmail } from "./emails";
import {
  EMAIL_VERIFICATION_TTL_SECONDS,
  PASSWORD_RESET_TTL_SECONDS,
} from "./session-policy";

const url = "https://polaris.example.invalid/link";
const secondsPerHour = 3600;

describe("link lifetime in the authentication e-mails", () => {
  it("keeps the lifetimes the server enforces", () => {
    expect([
      EMAIL_VERIFICATION_TTL_SECONDS,
      PASSWORD_RESET_TTL_SECONDS,
    ]).toEqual([86_400, 3600]);
  });

  it("states the verification link lifetime from its constant", async () => {
    const text = await render(<EmailVerificationEmail url={url} />, {
      plainText: true,
    });

    expect(text).toContain(
      `expira em ${EMAIL_VERIFICATION_TTL_SECONDS / secondsPerHour} horas`
    );
  });

  it("states the password reset link lifetime from its constant", async () => {
    const text = await render(<PasswordResetEmail url={url} />, {
      plainText: true,
    });

    expect(PASSWORD_RESET_TTL_SECONDS / secondsPerHour).toBe(1);
    expect(text).toContain("expira em 1 hora.");
  });
});
