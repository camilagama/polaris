import { describe, expect, it } from "vitest";
import { isNoAnswer, NoWorkerAnswerError } from "./connection";

function named(name: string): Error {
  const error = new Error("x");
  error.name = name;
  return error;
}

function withCause(cause: unknown): Error {
  return new Error("wrapper", { cause });
}

describe("a call that got no answer", () => {
  it.each(["NoWorkerAnswerError", "TimeoutError", "AbortError"])(
    "counts an Error named %s",
    (name) => {
      expect(isNoAnswer(named(name))).toBe(true);
    }
  );

  it.each(["TimeoutError", "AbortError"])(
    "counts the DOMException that fetch and AbortSignal.timeout throw as %s",
    (name) => {
      expect(isNoAnswer(new DOMException("x", name))).toBe(true);
    }
  );

  it("counts the error the module throws for a response that is not the Worker's", () => {
    expect(isNoAnswer(new NoWorkerAnswerError("intercepted"))).toBe(true);
  });

  it("counts a TypeError without a code, which is what fetch throws with no answer", () => {
    expect(isNoAnswer(new TypeError("Failed to fetch"))).toBe(true);
  });

  it("counts an Error whose cause is one of them, at any depth", () => {
    expect(isNoAnswer(withCause(new TypeError("Failed to fetch")))).toBe(true);
    expect(isNoAnswer(withCause(withCause(named("TimeoutError"))))).toBe(true);
  });
});

describe("a call that did get an answer", () => {
  it("does not count a TypeError with a code, which is an oRPC error", () => {
    const error = Object.assign(new TypeError("boom"), { code: "BAD_REQUEST" });

    expect(isNoAnswer(error)).toBe(false);
  });

  it("does not count a plain Error", () => {
    expect(isNoAnswer(new Error("boom"))).toBe(false);
  });

  it("does not count an object that only looks like one", () => {
    expect(isNoAnswer({ name: "TimeoutError" })).toBe(false);
  });

  it.each([null, undefined])("does not count %s", (value) => {
    expect(isNoAnswer(value)).toBe(false);
  });

  it("does not count an Error whose cause is not a no-answer either", () => {
    expect(isNoAnswer(withCause(new Error("boom")))).toBe(false);
    expect(isNoAnswer(withCause(null))).toBe(false);
  });
});
