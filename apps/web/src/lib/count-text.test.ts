import { describe, expect, it } from "vitest";
import { countText, pluralWord, quantityText } from "./count-text";

describe("countText", () => {
  it("usa o plural no zero", () => {
    expect(countText(0, "alteração", "alterações")).toBe("0 alterações");
  });

  it("usa o singular no um", () => {
    expect(countText(1, "alteração", "alterações")).toBe("1 alteração");
  });

  it("usa o plural acima de um", () => {
    expect(countText(2, "alteração", "alterações")).toBe("2 alterações");
  });

  it("separa o milhar", () => {
    expect(countText(1000, "alteração", "alterações")).toBe("1.000 alterações");
  });
});

describe("pluralWord", () => {
  it("usa o plural no zero", () => {
    expect(pluralWord(0, "entra", "entram")).toBe("entram");
  });

  it("usa o singular no um", () => {
    expect(pluralWord(1, "entra", "entram")).toBe("entra");
  });

  it("usa o plural acima de um", () => {
    expect(pluralWord(2, "entra", "entram")).toBe("entram");
  });
});

describe("quantityText", () => {
  it("usa o singular no um", () => {
    expect(quantityText(1, "unidade", "unidades")).toBe("1 unidade");
  });

  it("usa o plural no zero", () => {
    expect(quantityText(0, "unidade", "unidades")).toBe("0 unidades");
  });

  it("separa o milhar", () => {
    expect(quantityText(2_147_483_647, "unidade", "unidades")).toBe(
      "2.147.483.647 unidades"
    );
  });
});
