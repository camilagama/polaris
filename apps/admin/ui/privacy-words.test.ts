import { describe, expect, it } from "vitest";
import { dueText, labelOf, privacyCasePath, REQUEST_TYPES } from "./privacy";

const NOW = new Date("2027-02-27T15:00:00.000Z");

describe("a code of a closed list", () => {
  it("is a dash when the case has none", () => {
    expect(labelOf(REQUEST_TYPES, null)).toBe("—");
  });

  it("is said to be unknown when the page does not have it", () => {
    expect(labelOf(REQUEST_TYPES, "novo")).toBe("desconhecido: novo");
  });
});

describe("the due date in words, at its edges", () => {
  it("counts the days across the end of February", () => {
    expect(dueText("2027-03-01T15:00:00.000Z", false, NOW)).toEqual({
      day: "01/03/2027",
      text: "vence em 2 dias",
      warn: true,
    });
  });

  it("warns that a date it cannot read was not read", () => {
    expect(dueText("sem data", false, NOW)).toEqual({
      day: "—",
      text: "prazo não lido",
      warn: true,
    });
  });
});

describe("the path of a privacy case", () => {
  // the page's router takes the ID in lower case only
  it("writes the server's ID in lower case", () => {
    expect(privacyCasePath("0199A0A0-0000-7000-8000-00000000ABCD")).toBe(
      "/privacidade/0199a0a0-0000-7000-8000-00000000abcd"
    );
  });
});
