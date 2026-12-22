import { describe, expect, it } from "vitest";
import {
  activationSuppressionSecretsOf,
  type SecretBindings,
} from "./suppression";

const CURRENT = "suppression-current-0123456789-abcdefghij";

function bindingsWith(previous: string | undefined): SecretBindings {
  return {
    ACTIVATION_SUPPRESSION_HMAC_SECRET: CURRENT,
    ACTIVATION_SUPPRESSION_HMAC_SECRET_PREVIOUS: previous,
  } as SecretBindings;
}

describe("the previous secret of the suppression", () => {
  it("is ignored when the binding exists but is empty, so the current one keeps the tips on after the rotation is retired", () => {
    expect(activationSuppressionSecretsOf(bindingsWith(""))).toEqual({
      current: CURRENT,
    });
  });

  it("is ignored when the binding is absent", () => {
    expect(activationSuppressionSecretsOf(bindingsWith(undefined))).toEqual({
      current: CURRENT,
    });
  });

  it("turns the tips off when a previous one is set and is too short to use", () => {
    expect(
      activationSuppressionSecretsOf(bindingsWith("too-short"))
    ).toBeUndefined();
  });
});
