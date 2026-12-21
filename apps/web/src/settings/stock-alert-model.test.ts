import { describe, expect, it } from "vitest";
import {
  parseThreshold,
  savedNotice,
  STOCK_ALERT_OFF_NOTICE,
  thresholdText,
  unitWord,
} from "./stock-alert-model";

describe("what the stock alert field accepts", () => {
  it.each([
    ["", null],
    ["   ", null],
    ["1", 1],
    ["3", 3],
    [" 42 ", 42],
    ["9999", 9999],
  ])("%j is the limit %j", (text, value) => {
    expect(parseThreshold(text)).toEqual({ ok: true, value });
  });

  it.each([
    "0",
    "00",
    "10000",
    "-1",
    "+3",
    "2,5",
    "2.5",
    "abc",
    "3 unidades",
    "1e3",
  ])("refuses %j", (text) => {
    expect(parseThreshold(text)).toEqual({ ok: false });
  });
});

describe("the texts around the field", () => {
  it("writes the saved limit back, empty for the warning off", () => {
    expect(thresholdText(null)).toBe("");
    expect(thresholdText(7)).toBe("7");
  });

  it("says unidade only for exactly 1, typed or not", () => {
    expect(unitWord("1")).toBe("unidade");
    expect(unitWord(" 1 ")).toBe("unidade");
    expect(unitWord("")).toBe("unidades");
    expect(unitWord("2")).toBe("unidades");
    expect(unitWord("11")).toBe("unidades");
    expect(unitWord("abc")).toBe("unidades");
  });

  it("says what saving did with the limit the server kept", () => {
    expect(savedNotice(3)).toBe(
      "Aviso ligado: variantes com até 3 unidades aparecem como Baixo."
    );
    expect(savedNotice(1)).toBe(
      "Aviso ligado: variantes com até 1 unidade aparecem como Baixo."
    );
    expect(savedNotice(null)).toBe(STOCK_ALERT_OFF_NOTICE);
    expect(STOCK_ALERT_OFF_NOTICE).toBe("Aviso desligado.");
  });
});
