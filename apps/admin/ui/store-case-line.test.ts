import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { byTag, type FakeElement } from "./test-dom";
import {
  type Answer,
  alertOf,
  diagnostics,
  json,
  mount,
  screenContext,
} from "./test-page";

/** The line of an open case in "Atendimentos desta loja", and what that box says when its read is refused. */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const CASE = "0199a0a0-0000-7000-8000-00000000c0de";

const open = (cases: Answer) =>
  mount(
    [cases, json(diagnostics({ id: STORE }))],
    undefined,
    undefined,
    screenContext({ id: STORE, screen: "loja" })
  );

const openCases = (reason: string) =>
  json({
    cases: [
      {
        id: CASE,
        kind: "support",
        openedAt: "2026-10-28T13:05:00.000Z",
        organizationId: STORE,
        reason,
        status: "open",
      },
    ],
    next: null,
  });

const caseLine = (root: FakeElement) =>
  byTag(root, "li").find((line) =>
    line.textContent.startsWith("Aberto em ")
  ) as FakeElement;

describe("Atendimentos desta loja: a long reason", () => {
  it("is cut on the line and said whole in its title", async () => {
    const reason = "estoque ".repeat(30).trim();
    const { root } = await open(openCases(reason));

    const [shown] = byTag(caseLine(root), "span");

    expect(shown?.textContent.length).toBeLessThan(90);
    expect(reason.startsWith(shown?.textContent.slice(0, 40) ?? "-")).toBe(
      true
    );
    expect(shown?.getAttribute("title")).toBe(reason);
  });
});

describe("Atendimentos desta loja: a read refused as invalid", () => {
  it("says the Admin failed, not that a search was refused", async () => {
    const { root } = await open(json({ error: "invalid_request" }, 400));

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
  });
});
