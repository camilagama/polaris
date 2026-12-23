import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { caseProblemText, limitText } from "./refusal";

describe("the sentence of a refusal", () => {
  it("says the plain 429 sentence when the server gave no wait", () => {
    expect(limitText({ ok: false, problem: "rate_limited" })).toBe(
      PROBLEM_TEXT.rate_limited
    );
  });

  it("says an invalid request on a case screen as the plain failure", () => {
    expect(caseProblemText("invalid")).toBe(PROBLEM_TEXT.failed);
  });
});
