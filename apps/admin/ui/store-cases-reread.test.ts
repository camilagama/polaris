import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { allElements, buttons, byTag, type FakeElement } from "./test-dom";
import {
  type Answer,
  accessRedirect,
  alertOf,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

/**
 * "Atendimentos desta loja" offers to read its list again when the read fails, and the button does what the operator
 * asked: a good read lands the focus on the sentence of the result, a failed one on the alert.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const REREAD = "Reler os atendimentos";
const DOWN = () => json({ error: "unavailable" }, 503);

const openCase = (id: string) => ({
  id,
  kind: "support",
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId: STORE,
  reason: "Dono pediu ajuda com o estoque",
  status: "open",
});

const page = (...ids: string[]) =>
  json({ cases: ids.map(openCase), next: null });

const state = () => json(diagnostics({ id: STORE }));

const open = ([first, ...later]: Answer[], who: Answer = json(OWNER)) =>
  mount(
    [...(first === undefined ? [] : [first]), state(), ...later],
    who,
    undefined,
    screenContext({ id: STORE, screen: "loja" })
  );

const reread = (root: FakeElement) => buttons(root, REREAD)[0];

const statusLine = (root: FakeElement, text: string) => {
  const line = allElements(root).find(
    (element) =>
      element.getAttribute("role") === "status" && element.textContent === text
  );
  if (line === undefined) {
    throw new Error(`no status line ${text}`);
  }
  return line;
};

const press = async (root: FakeElement) => {
  const button = reread(root);
  if (button === undefined) {
    throw new Error("no reread button");
  }
  button.click();
  await flush();
};

const casesCalls = (calls: { path: string }[]) =>
  calls.filter((call) => call.path.startsWith("/api/support-cases"));

describe("Reler os atendimentos", () => {
  it("shows after the alert when the read fails, and a good read hides it and focuses the count", async () => {
    const { calls, document, root } = await open([DOWN(), page("c1", "c2")]);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(reread(root)?.getAttribute("class")).toBe("secondary");
    const area = byTag(root, "section").find(
      (section) =>
        section.getAttribute("aria-labelledby") === "casos-loja-titulo"
    );
    const order = (area?.children ?? []).map((child) =>
      child.getAttribute("class")
    );
    expect(order.slice(1, 4)).toEqual(["notice", null, "case-list"]);
    expect(area?.children[2]?.children[0]).toBe(reread(root));
    expect(casesCalls(calls)).toHaveLength(1);

    await press(root);

    expect(casesCalls(calls)).toHaveLength(2);
    expect(casesCalls(calls)[1]?.path).toBe(casesCalls(calls)[0]?.path);
    expect(reread(root)).toBeUndefined();
    expect(document.activeElement).toBe(
      statusLine(root, "2 atendimentos abertos.")
    );
  });

  it("with no open case, a good read focuses the sentence that says so", async () => {
    const { document, root } = await open([DOWN(), page()]);

    await press(root);

    expect(reread(root)).toBeUndefined();
    expect(document.activeElement).toBe(
      statusLine(root, "Nenhum atendimento aberto desta loja.")
    );
  });

  it("stays after a second failure, with the focus on the alert", async () => {
    const { document, root } = await open([DOWN(), DOWN()]);

    await press(root);

    const alert = alertOf(root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alert);
    expect(reread(root)?.getAttribute("aria-disabled")).toBe("false");
  });

  it("makes one read for two touches while it reads, and stays in the page, aria-disabled", async () => {
    let release: (answer: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const { calls, root } = await open([DOWN(), () => held]);

    const button = reread(root);
    button?.click();
    button?.click();
    await flush();

    expect(casesCalls(calls)).toHaveLength(2);
    expect(reread(root)).toBe(button);
    expect(button?.getAttribute("aria-disabled")).toBe("true");

    release(page("c1"));
    await flush();
    expect(casesCalls(calls)).toHaveLength(2);
    expect(reread(root)).toBeUndefined();
  });

  it("shows when the answer has no cases", async () => {
    const { root } = await open([json({ next: null })]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(reread(root)).toBeDefined();
  });

  it("shows when the network fails", async () => {
    const { root } = await open([new Error("offline")]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(reread(root)).toBeDefined();
  });

  it("does not show when the operator has no permission", async () => {
    const { root } = await open([json({ error: "forbidden" }, 403)]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.forbidden);
    expect(reread(root)).toBeUndefined();
  });

  it.each([
    ["forbidden", () => json({ error: "forbidden" }, 403), "forbidden"],
    ["session", () => accessRedirect(), "session"],
  ] as const)(
    "a reread that ends in %s takes the button away and focuses the alert",
    async (_name, answer, problem) => {
      const { document, root } = await open([DOWN(), answer()]);

      await press(root);

      const alert = alertOf(root);
      expect(alert?.textContent).toBe(PROBLEM_TEXT[problem]);
      expect(reread(root)).toBeUndefined();
      expect(document.activeElement).toBe(alert);
    }
  );

  it("does not show when the session is over", async () => {
    const { root } = await open([accessRedirect()]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.session);
    expect(reread(root)).toBeUndefined();
  });

  it("an automatic failure keeps the focus on the field the operator is typing in", async () => {
    let release: (answer: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const { document, root } = await mount(
      [() => held, state()],
      undefined,
      undefined,
      screenContext({ id: STORE, screen: "loja" })
    );
    const [field] = byTag(root, "a");
    if (field === undefined) {
      throw new Error("no link on the screen");
    }
    field.focus();
    release(DOWN());
    await flush();

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(reread(root)).toBeDefined();
    expect(document.activeElement).toBe(field);
  });
});
