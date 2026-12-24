import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons } from "./test-dom";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

/** The list of privacy cases: the button of a read that is out, and what a refused read says. */

const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const list = (answers: Answer[]) =>
  mount(
    answers,
    json(PRIVACY),
    undefined,
    screenContext({ screen: "privacidade" })
  );

describe("the list of privacy cases", () => {
  it("marks Carregar mais off while the next page is out", async () => {
    const { root } = await list([
      json({ cases: [], next: "cursor-1" }),
      () => new Promise<Response>(() => undefined),
    ]);

    buttons(root, "Carregar mais")[0]?.click();
    await flush();

    expect(
      buttons(root, "Carregar mais")[0]?.getAttribute("aria-disabled")
    ).toBe("true");
  });

  it("says the Admin failed on a 400, which is nothing the operator typed", async () => {
    const { root } = await list([json({}, 400)]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
  });
});
