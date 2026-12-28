import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADMIN_SHEET_OUTPUT, ADMIN_SHEET_SOURCE } from "./admin-sheet";

const repository = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, repository), "utf8");

const APP_VARIANT = /destructive:\s*"([^"]+)"/;
const ADMIN_RULE =
  /button\.destructive \{\s*\/\* dash: apps\/web\/src\/ui\/button\.tsx \*\/\s*@apply ([^;]+);/;

const classes = (text: string | undefined) => (text ?? "").split(" ").sort();

describe("the Admin's danger button", () => {
  it("takes exactly the classes of the app's destructive button", () => {
    const app = read("apps/web/src/ui/button.tsx").match(APP_VARIANT)?.[1];
    const admin = read(ADMIN_SHEET_SOURCE).match(ADMIN_RULE)?.[1];

    expect(classes(app)).toContain("text-destructive");
    expect(classes(admin)).toEqual(classes(app));
  });

  it("is left out of the ink button's rule, in the sheet the page loads", () => {
    const sheet = read(ADMIN_SHEET_OUTPUT);

    expect(sheet).toContain("button:not(.secondary, .ghost, .destructive) {");
    expect(sheet).not.toContain("button:not(.secondary, .ghost) {");
    expect(sheet).toContain("button.destructive {");
  });
});
