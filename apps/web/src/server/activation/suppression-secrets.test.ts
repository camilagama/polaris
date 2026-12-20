import { describe, expect, it } from "vitest";
import { activationSuppressionSecretsOf } from "./suppression";

const CURRENT = "c".repeat(32);
const PREVIOUS = "p".repeat(32);

describe("the length of the suppression's secrets: the 32-character edge", () => {
  it("takes a current secret of exactly 32 characters, so the tips keep going out", () => {
    expect(
      activationSuppressionSecretsOf({
        ACTIVATION_SUPPRESSION_HMAC_SECRET: CURRENT,
      })
    ).toEqual({ current: CURRENT });
  });

  it("takes a previous secret of exactly 32 characters, so the suppressions under it still count", () => {
    expect(
      activationSuppressionSecretsOf({
        ACTIVATION_SUPPRESSION_HMAC_SECRET: CURRENT,
        ACTIVATION_SUPPRESSION_HMAC_SECRET_PREVIOUS: PREVIOUS,
      })
    ).toEqual({ current: CURRENT, previous: PREVIOUS });
  });

  it("refuses one character less, as the current secret and as the previous one", () => {
    expect(
      activationSuppressionSecretsOf({
        ACTIVATION_SUPPRESSION_HMAC_SECRET: "c".repeat(31),
      })
    ).toBeUndefined();
    expect(
      activationSuppressionSecretsOf({
        ACTIVATION_SUPPRESSION_HMAC_SECRET: CURRENT,
        ACTIVATION_SUPPRESSION_HMAC_SECRET_PREVIOUS: "p".repeat(31),
      })
    ).toBeUndefined();
  });
});
