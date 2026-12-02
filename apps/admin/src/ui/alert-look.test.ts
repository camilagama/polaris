import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The look of the Admin's error, warning and audit note (the app's `Alert`), and of the buttons that wrap, read in the
 * sheet the page loads: a jsdom has no layout, so what the page's tests cannot see is held here, rule by rule.
 */

const sheet = readFileSync(
  join(fileURLToPath(new URL("../../ui/", import.meta.url)), "admin.css"),
  "utf8"
);

const SPECIAL = /[.*+?^${}()|[\]\\>]/g;
const WHITESPACE_RUN = /\s+/g;
const STRIPE = /border-left:\s*4px/;
const DESTRUCTIVE_TEXT = /^color: var\(--destructive\)/;
const LOADS_URL = /url\(/;
const ERROR_BORDER =
  /\.alert \{\s*border-color: color-mix\(in oklab, var\(--destructive\) 30%, transparent\)/;
const ERROR_GROUND =
  /\.alert \{\s*background-color: color-mix\(in oklab, var\(--destructive\) 10%, transparent\)/;
const WARNING_BORDER =
  /\.warning \{\s*border-color: color-mix\(in oklab, var\(--warning\) 30%, transparent\)/;
const WARNING_GROUND =
  /\.warning \{\s*background-color: color-mix\(in oklab, var\(--warning\) 10%, transparent\)/;

/** The declarations of the rule whose selector list is written exactly like this, in the order the sheet has them. */
function rule(text: string, selector: string): string[] {
  const escaped = selector
    .split(",")
    .map((part) => part.trim().replace(SPECIAL, "\\$&"))
    .join(",\\s*");
  const found = text.match(
    new RegExp(`(?:^|[{}])\\s*${escaped}\\s*\\{([^{}]*)\\}`)
  );
  return (found?.[1] ?? "")
    .split(";")
    .map((line) => line.trim().replace(WHITESPACE_RUN, " "))
    .filter(Boolean);
}

const KINDS = ".alert, .warning, .audit";

describe("the error, the warning and the audit note are the app's Alert", () => {
  it("has a 1 px border all round, never a thick stripe on one side", () => {
    expect(sheet).not.toMatch(STRIPE);
    const common = rule(sheet, KINDS);
    expect(common).toEqual(
      expect.arrayContaining([
        "border-width: 1px",
        "color: var(--foreground)",
        "padding: 0.625rem 0.75rem 0.625rem 2.25rem",
      ])
    );
    expect(common.some((line) => line.startsWith("border-left"))).toBe(false);
  });

  it("keeps the text in the foreground colour and in normal weight: the kind is in the border, the ground and the icon", () => {
    for (const kind of [".alert", ".warning", ".audit"]) {
      const lines = rule(sheet, kind);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.some((line) => line.startsWith("font-weight"))).toBe(false);
      expect(lines.some((line) => DESTRUCTIVE_TEXT.test(line))).toBe(false);
    }
  });

  it("gives the error a soft destructive ground and border, and the warning a soft warning one", () => {
    expect(sheet).toMatch(ERROR_BORDER);
    expect(sheet).toMatch(ERROR_GROUND);
    expect(sheet).toMatch(WARNING_BORDER);
    expect(sheet).toMatch(WARNING_GROUND);
  });

  it("draws the icon in the sheet, with no image, and says nothing for it to a reader that knows the alternative text", () => {
    const icon = rule(
      sheet,
      ".alert::before, .warning::before, .audit::before"
    );
    expect(icon).toContain('content: "!"');
    expect(icon).toContain("position: absolute");
    expect(rule(sheet, ".alert::before, .warning::before")).toContain(
      'content: "!" / ""'
    );
    expect(rule(sheet, ".audit::before")).toContain('content: "i"');
    expect(sheet.replace(WHITESPACE_RUN, " ")).toContain(
      '@supports (content: "i" / "") { .audit::before { content: "i" / ""; } }'
    );
    expect(sheet).not.toMatch(LOADS_URL);
  });

  it("sees a rule that is gone or a stripe that came back (control)", () => {
    const planted =
      ".alert, .warning, .audit {\n  border-left: 4px solid red;\n}";
    expect(rule(planted, KINDS)).toEqual(["border-left: 4px solid red"]);
    expect(rule(planted, ".alert")).toEqual([]);
    expect(rule("", KINDS)).toEqual([]);
    expect(STRIPE.test(planted)).toBe(true);
  });
});

describe("the buttons of the action panels wrap instead of running out of the card", () => {
  const WRAPPING = [
    ".button-row button",
    ".button-link",
    ".action-panel button",
    ".area > button",
  ];

  it("lists the panel's own buttons, with a line that wraps and a height that grows", () => {
    const lines = rule(sheet, WRAPPING.join(", "));
    expect(lines).toEqual(
      expect.arrayContaining([
        "max-width: 100%",
        "height: auto",
        "min-height: var(--h-md)",
        "white-space: normal",
      ])
    );
  });

  it("sees the list without the panel's buttons (control)", () => {
    const planted =
      ".button-row button, .button-link {\n  white-space: normal;\n}";
    expect(rule(planted, WRAPPING.join(", "))).toEqual([]);
  });
});

describe("what the stores' list shows while it reads", () => {
  it("dims the table it keeps and holds the place of the first one with five lines of its height", () => {
    expect(rule(sheet, ".results.refreshing")).toEqual(["opacity: 0.6"]);
    expect(rule(sheet, ".skeleton-row")).toEqual(
      expect.arrayContaining(["display: block", "height: 2.5rem"])
    );
  });

  it("puts the sentence of where the actions are and its button side by side, and lets them stack", () => {
    expect(rule(sheet, ".hint-row")).toEqual(
      expect.arrayContaining(["display: flex", "flex-wrap: wrap"])
    );
  });
});
