// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { attentionCountText } from "./app-shell";

describe("attentionCountText", () => {
  it("diz o singular no um", () => {
    expect(attentionCountText(1)).toBe("1 registro recusado");
  });

  it("separa o milhar como a Início", () => {
    expect(attentionCountText(1200)).toBe("1.200 registros recusados");
  });
});
