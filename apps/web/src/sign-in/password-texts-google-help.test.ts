import { describe, expect, it } from "vitest";
import { GOOGLE_ACCOUNT_HELP } from "./password-texts";
import { GOOGLE_BUTTON } from "./sign-in-texts";

const NO_BREAK_SPACE = "\u00a0";

const glued = (name: string): string => name.replaceAll(" ", NO_BREAK_SPACE);

const hasInnerBreak = (line: string, name: string): boolean =>
  line.includes(name) && !line.includes(glued(name));

describe("the Google help under a wrong password", () => {
  it("names the button with no break point inside the name", () => {
    expect(GOOGLE_ACCOUNT_HELP).toContain(glued(GOOGLE_BUTTON));
    expect(hasInnerBreak(GOOGLE_ACCOUNT_HELP, GOOGLE_BUTTON)).toBe(false);
  });

  it("keeps the words: with the no-break spaces read as spaces it is the same sentence", () => {
    expect(GOOGLE_ACCOUNT_HELP.replaceAll(NO_BREAK_SPACE, " ")).toBe(
      `Conta do Google? Use ${GOOGLE_BUTTON}.`
    );
  });

  it("catches an ordinary space coming back inside the name (planted control)", () => {
    const regressed = GOOGLE_ACCOUNT_HELP.replace(
      glued(GOOGLE_BUTTON),
      GOOGLE_BUTTON
    );

    expect(hasInnerBreak(regressed, GOOGLE_BUTTON)).toBe(true);
    expect(regressed).not.toContain(glued(GOOGLE_BUTTON));
  });
});
