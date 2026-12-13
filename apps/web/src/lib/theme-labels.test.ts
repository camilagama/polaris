import { describe, expect, it } from "vitest";
import { THEME_LABELS, THEMES } from "./theme";

describe("THEME_LABELS", () => {
  it("names each theme exactly as the menus show it", () => {
    expect(THEME_LABELS).toEqual({
      claro: "Claro",
      escuro: "Escuro",
      sistema: "Automático",
    });
  });

  it("has one key for each item of THEMES and nothing else", () => {
    expect(Object.keys(THEME_LABELS).sort()).toEqual([...THEMES].sort());
  });
});
