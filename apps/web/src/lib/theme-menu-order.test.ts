import { describe, expect, it } from "vitest";
import { THEME_LABELS, THEMES } from "./theme";

describe("the appearance choices, as THEMES and THEME_LABELS give them to the menus", () => {
  it("are Automático, Claro and Escuro, in that order", () => {
    expect(THEMES.map((theme) => THEME_LABELS[theme])).toEqual([
      "Automático",
      "Claro",
      "Escuro",
    ]);
  });
});
