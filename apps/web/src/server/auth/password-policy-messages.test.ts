import { describe, expect, it } from "vitest";
import {
  PasswordPolicyError,
  type PasswordPolicyErrorCode,
  passwordPolicyErrorDetails,
} from "./password-policy";

describe("the answer of a refused password", () => {
  it.each<[PasswordPolicyErrorCode, string]>([
    ["password_invalid_unicode", "Password contains unsupported Unicode."],
    ["password_missing_lowercase", "Password needs a lowercase letter."],
    ["password_missing_number", "Password needs a number."],
    ["password_missing_uppercase", "Password needs an uppercase letter."],
    ["password_too_long", "Password exceeds the maximum length."],
    ["password_too_short", "Password does not meet the minimum length."],
  ])("says %s in its own words, with status 400", (code, message) => {
    expect(passwordPolicyErrorDetails(new PasswordPolicyError(code))).toEqual({
      code,
      message,
      status: 400,
    });
  });
});
