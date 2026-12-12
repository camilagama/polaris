import {
  PASSWORD_MAX_CHARACTERS,
  PASSWORD_MIN_CHARACTERS,
} from "@polaris/domain/auth/password-rules";
import { describe, expect, it } from "vitest";
import {
  PASSWORD_REQUIREMENT_TEXTS,
  PASSWORD_TOO_LONG,
  PASSWORD_TOO_SHORT,
} from "./password-texts";

describe("the password limits in the texts", () => {
  it("are built from the domain constants", () => {
    expect(PASSWORD_REQUIREMENT_TEXTS.length).toBe(
      `Pelo menos ${PASSWORD_MIN_CHARACTERS} caracteres`
    );
    expect(PASSWORD_TOO_SHORT).toBe(
      `Use pelo menos ${PASSWORD_MIN_CHARACTERS} caracteres.`
    );
    expect(PASSWORD_TOO_LONG).toBe(
      `A senha pode ter no máximo ${PASSWORD_MAX_CHARACTERS} caracteres.`
    );
  });

  it("keep the sentence the person reads today", () => {
    expect(PASSWORD_REQUIREMENT_TEXTS.length).toBe("Pelo menos 8 caracteres");
    expect(PASSWORD_TOO_SHORT).toBe("Use pelo menos 8 caracteres.");
    expect(PASSWORD_TOO_LONG).toBe(
      "A senha pode ter no máximo 128 caracteres."
    );
  });
});
