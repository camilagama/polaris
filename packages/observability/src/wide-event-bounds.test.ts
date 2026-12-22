import { describe, expect, it } from "vitest";
import { describeError, isSqlState } from "./wide-event";

/** A provider can put user input in the class or the code of an error. */
describe("how long the class and the code of an error may be", () => {
  const longest = `E${"a".repeat(63)}`;

  it("keeps 64 characters", () => {
    expect(describeError({ code: longest, name: longest })).toEqual({
      errorClass: longest,
      errorCode: longest,
    });
  });

  it("leaves out 65", () => {
    expect(describeError({ code: `${longest}a`, name: `${longest}a` })).toEqual(
      { errorClass: "UnknownError" }
    );
  });

  it("does not take a class that starts with a digit", () => {
    expect(describeError({ name: "12345" })).toEqual({
      errorClass: "UnknownError",
    });
  });
});

describe("the classes of SQLSTATE", () => {
  // PostgreSQL manual, Appendix A
  const classes = [
    "00 01 02 03 08 09 0A 0B 0F 0L 0P",
    "20 21 22 23 24 25 26 27 28 2B 2D 2F",
    "34 38 39 3B 3D 3F 40 42 44",
    "53 54 55 57 58 72 F0 HV P0 XX",
  ].flatMap((line) => line.split(" "));

  it.each(classes)("accepts a code of class %s", (sqlClass) => {
    expect(isSqlState(`${sqlClass}000`)).toBe(true);
  });

  it("does not take a longer code that ends like a SQLSTATE", () => {
    expect(isSqlState("ERR23505")).toBe(false);
  });
});
