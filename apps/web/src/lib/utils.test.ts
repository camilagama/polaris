import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("keeps a theme font size next to a text color", () => {
    expect(cn("text-muted-foreground text-support")).toBe(
      "text-muted-foreground text-support"
    );
  });

  it("lets a later theme font size replace an earlier Tailwind one", () => {
    expect(cn("text-sm", "text-support")).toBe("text-support");
  });

  it("lets h-auto replace a control height of the theme", () => {
    expect(cn("h-ctl-md", "h-auto")).toBe("h-auto");
  });

  it("lets a later form or read container width win", () => {
    expect(cn("max-w-form", "max-w-read")).toBe("max-w-read");
  });

  it("ignores falsy inputs", () => {
    expect(cn("p-2", false, undefined, "p-4")).toBe("p-4");
  });
});
