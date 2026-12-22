import { describe, expect, it } from "vitest";
import { isSafeAuthCallbackPath } from "./return-path";

describe("isSafeAuthCallbackPath and the at sign", () => {
  it("accepts an at sign in the path", () => {
    expect(isSafeAuthCallbackPath("/vendas/@loja")).toBe(true);
  });
});
