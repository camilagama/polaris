import { describe, expect, it } from "vitest";
import {
  type AuthAnswer,
  changeOutcome,
  errorCode,
  linkOutcome,
  lockMinutes,
  newPasswordProblem,
  postAuth,
  resetOutcome,
  signInOutcome,
  signUpOutcome,
  takeFragmentToken,
} from "./password-model";

const answer = (status: number, code: string | null = null): AuthAnswer => ({
  body: null,
  code,
  status,
});

describe("the code of an answer that says none", () => {
  it.each([
    ["no body at all", null],
    ["a body that is only text", "forbidden"],
    ["a body that is a number", 7],
    ["a body with no code and no error", {}],
    ["an error that is null", { error: null }],
    ["an error that is only text", { error: "forbidden" }],
    ["an error whose code is not text", { error: { code: 5 } }],
  ])("is null for %s", (_label, body) => {
    expect(errorCode(body)).toBeNull();
  });
});

describe("the body of an answer that the server sent", () => {
  const read = (text: string) =>
    postAuth(
      "/api/auth/sign-in/email",
      {},
      {
        fetcher: async () =>
          new Response(text, {
            headers: { "content-type": "application/json" },
            status: 200,
          }),
      }
    );

  it.each([
    ["a list", "[1,2]"],
    ["text", '"ok"'],
    ["a number", "7"],
    ["null", "null"],
    ["something that is not JSON", "<html>"],
  ])("is dropped when it is %s", async (_label, text) => {
    expect((await read(text)).body).toBeNull();
  });

  it("is kept when it is an object", async () => {
    expect((await read('{"retryAfterSeconds":60}')).body).toEqual({
      retryAfterSeconds: 60,
    });
  });
});

describe("the token of a link in the address bar", () => {
  const taken = (token: string) =>
    takeFragmentToken(
      { hash: `#token=${token}`, pathname: "/redefinir-senha", search: "" },
      { replaceState: () => undefined }
    );

  it("is accepted at 2048 characters and refused at 2049", () => {
    expect(taken("a".repeat(2048))).toBe("a".repeat(2048));
    expect(taken("a".repeat(2049))).toBeNull();
  });
});

describe("a new password at the limit of characters", () => {
  it("is accepted at 128 characters and too long at 129", () => {
    expect(newPasswordProblem(`Aa1${"b".repeat(125)}`)).toBeNull();
    expect(newPasswordProblem(`Aa1${"b".repeat(126)}`)).toBe("too_long");
  });
});

describe("the minutes of a lock that the server gave no usable time for", () => {
  it.each([
    ["not a number", "120"],
    ["not a number at all", Number.NaN],
    ["no end", Number.POSITIVE_INFINITY],
    ["missing", undefined],
  ])("are the 15 of the rule when it is %s", (_label, seconds) => {
    expect(lockMinutes(seconds)).toBe(15);
  });
});

describe("an answer that is neither a success nor one the screen knows", () => {
  it.each([
    [
      "sign-in",
      (a: AuthAnswer) => signInOutcome(a),
      { failure: "unavailable", kind: "failure" },
    ],
    [
      "sign-up",
      (a: AuthAnswer) => signUpOutcome(a),
      { failure: "unavailable", kind: "failure" },
    ],
    [
      "reset",
      (a: AuthAnswer) => resetOutcome(a),
      { failure: "unavailable", kind: "failure" },
    ],
    [
      "change",
      (a: AuthAnswer) => changeOutcome(a),
      { failure: "unavailable", kind: "failure" },
    ],
    ["link", (a: AuthAnswer) => linkOutcome(a), "unavailable"],
  ])(
    "is not a success at status 300 for the %s",
    (_label, outcome, expected) => {
      expect(outcome(answer(300))).toEqual(expected);
    }
  );
});

describe("a password reset that the server refused", () => {
  it.each([
    [
      "the code of a token that is no good, at a status that is not 400",
      answer(410, "INVALID_TOKEN"),
    ],
    ["a status 400 with no code", answer(400)],
  ])("says the link is no good for %s", (_label, refused) => {
    expect(resetOutcome(refused)).toEqual({ kind: "link-invalid" });
  });
});
