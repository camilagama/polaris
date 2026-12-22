import { describe, expect, it } from "vitest";
import { cn } from "./utils";

const FONT_SIZES = [
  "micro",
  "support",
  "reading",
  "section",
  "heading",
  "title",
  "value-sm",
  "value-md",
  "value-lg",
  "value-xl",
] as const;

const CONTROL_HEIGHTS = [
  "ctl-xs",
  "ctl-sm",
  "ctl-md",
  "ctl-lg",
  "ctl-xl",
] as const;

describe("cn with every size of the theme", () => {
  it.each(FONT_SIZES)("text-%s is a size, not a color", (size) => {
    expect(cn(`text-${size} text-muted-foreground`)).toBe(
      `text-${size} text-muted-foreground`
    );
    expect(cn("text-sm", `text-${size}`)).toBe(`text-${size}`);
  });

  it.each(CONTROL_HEIGHTS)("h-%s yields to h-auto", (height) => {
    expect(cn(`h-${height}`, "h-auto")).toBe("h-auto");
  });
});
