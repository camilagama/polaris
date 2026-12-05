import { describe, expect, it } from "vitest";
import { readTheme } from "./generate-color-tokens.mjs";

// readTheme reads packages/ui/src/theme.css, where every declaration ends with a semicolon. A stylesheet is still
// valid when the last declaration of a block has none, and the script must read it the same way.
describe("readTheme: the last declaration of a block", () => {
  it("is read when it has no semicolon", () => {
    const css = [
      ":root { --background: oklch(1 0 0); --foreground: oklch(0.2 0.04 250) }",
      ".dark { --background: oklch(0.2 0.02 250); --foreground: oklch(0.98 0 0) }",
      "@theme { --radius: 0.5rem; --color-ring: var(--ring) }",
    ].join("\n");
    expect(readTheme(css)).toEqual({
      dark: {
        background: "oklch(0.2 0.02 250)",
        foreground: "oklch(0.98 0 0)",
      },
      light: { background: "oklch(1 0 0)", foreground: "oklch(0.2 0.04 250)" },
      theme: { "color-ring": "var(--ring)", radius: "0.5rem" },
    });
  });

  it("is read when it is the only declaration of the block", () => {
    const css =
      ":root { --background: oklch(1 0 0) }\n.dark { --background: oklch(0.2 0 0) }\n@theme { --radius: 0.5rem }";
    const { dark, light, theme } = readTheme(css);
    expect(light).toEqual({ background: "oklch(1 0 0)" });
    expect(dark).toEqual({ background: "oklch(0.2 0 0)" });
    expect(theme).toEqual({ radius: "0.5rem" });
  });

  it("is read with the same value as when it ends with a semicolon", () => {
    const open =
      ":root { --a: 1; --b: calc(1px + 2px) }\n.dark { --a: 2 }\n@theme { --c: 3 }";
    const closed =
      ":root { --a: 1; --b: calc(1px + 2px); }\n.dark { --a: 2; }\n@theme { --c: 3; }";
    expect(readTheme(open)).toEqual(readTheme(closed));
  });
});
