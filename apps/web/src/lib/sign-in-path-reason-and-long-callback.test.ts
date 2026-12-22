import { describe, expect, it } from "vitest";
import { buildSocialSignInRequest, parseSignInSearch } from "./sign-in-path";

describe("parseSignInSearch reasons", () => {
  it("reads each of the three reasons the screen can be opened with", () => {
    for (const reason of ["recente", "saiu", "sessao"]) {
      expect(parseSignInSearch(`?motivo=${reason}`)).toEqual({ reason });
    }
  });
});

describe("buildSocialSignInRequest with a destination too long once encoded", () => {
  it("sends the start when the encoded callback would not pass the app's own rule", () => {
    const destination = `/${"é".repeat(150)}`;
    const request = buildSocialSignInRequest(destination);

    expect(request.callbackURL).toBe("/entrar");
  });
});
