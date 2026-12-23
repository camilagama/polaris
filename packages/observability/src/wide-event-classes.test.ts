import { describe, expect, it } from "vitest";
import { isSqlState } from "./wide-event";

describe("the classes 0Z and 10 of PostgreSQL", () => {
  it.each(["0Z000", "0Z002", "10608"])("accepts the SQLSTATE %s", (code) => {
    expect(isSqlState(code)).toBe(true);
  });

  // class 10 has one code; any other five digits from 10 are a provider's
  it.each(["10000", "10609", "106080"])("rejects %s", (code) => {
    expect(isSqlState(code)).toBe(false);
  });
});
