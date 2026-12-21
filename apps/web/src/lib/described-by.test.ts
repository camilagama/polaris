import { describe, expect, it } from "vitest";
import { describedByIds } from "./described-by";

describe("describedByIds", () => {
  it("devolve undefined quando só há valores vazios", () => {
    expect(describedByIds()).toBeUndefined();
    expect(describedByIds(false, null, undefined, "")).toBeUndefined();
  });

  it("tira false, null, undefined e texto vazio", () => {
    expect(describedByIds(false, "a", null, undefined, "", "b")).toBe("a b");
  });

  it("mantém a ordem e junta com um espaço", () => {
    expect(describedByIds("z", "a", "m")).toBe("z a m");
  });
});
