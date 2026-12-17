import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  allElements,
  buttons,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  accessRedirect,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

/**
 * "Pedidos de dados" offers to read the first page again when it fails to load, and the button does what the operator
 * asked: a good read lands the focus on the sentence of the count, a failed one on the alert.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NEXT = "0199a0a0-0000-7000-8000-00000000c0de";
const REREAD = "Reler os pedidos";
const OPEN_PATH = "/api/privacy-cases?filter=open&limit=25";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};
const DOWN = () => json({ error: "unavailable" }, 503);

const item = (id: string) => ({
  dueAt: "2026-11-14T15:00:00.000Z",
  dueInDays: 9,
  id,
  openedAt: "2026-10-30T15:00:00.000Z",
  organizationId: STORE,
  organizationName: "Loja da Ana",
  overdue: false,
  requesterKind: "data_subject",
  requestType: "deletion",
  stage: "role_determined",
  status: "open",
});

const page = (ids: string[], next: string | null = null) =>
  json({ cases: ids.map(item), next });

const open = (
  answers: Answer[],
  listState: "abertos" | "fechados" = "abertos"
) =>
  mount(
    answers,
    json(PRIVACY),
    () => NOW,
    screenContext({ listState, screen: "privacidade" })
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

const seen = (root: FakeElement) => visibleText(root).includes(REREAD);

const press = async (root: FakeElement) => {
  const button = reread(root);
  if (button === undefined) {
    throw new Error("no reread button");
  }
  button.click();
  await flush();
};

const listCalls = (calls: { path: string }[]) =>
  calls.filter((call) => call.path.startsWith("/api/privacy-cases?"));

const dataRows = (root: FakeElement) =>
  byTag(root, "tbody").flatMap((body) => body.children);

describe("Reler os pedidos", () => {
  it("shows after the alert when the read fails, and a good read hides it and focuses the count", async () => {
    const { calls, document, root } = await open([DOWN(), page(["a1", "a2"])]);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(reread(root)?.getAttribute("class")).toBe("secondary");
    expect(seen(root)).toBe(true);
    const area = byTag(root, "section").find(
      (section) =>
        section.getAttribute("aria-labelledby") === "privacidade-titulo"
    );
    const children = area?.children ?? [];
    const noticeAt = children.findIndex(
      (child) => child.getAttribute("class") === "notice"
    );
    expect(children[noticeAt + 1]?.children[0]).toBe(reread(root));
    expect(listCalls(calls)).toHaveLength(1);

    await press(root);

    expect(listCalls(calls)).toHaveLength(2);
    expect(listCalls(calls)[1]?.path).toBe(OPEN_PATH);
    expect(reread(root)).toBeUndefined();
    expect(seen(root)).toBe(false);
    expect(dataRows(root)).toHaveLength(2);
    expect(document.activeElement).toBe(statusLine(root, "2 atendimentos."));
  });

  it("a good read with more pages shows Carregar mais and says there is more", async () => {
    const { document, root } = await open([DOWN(), page(["a1"], NEXT)]);

    await press(root);

    expect(document.activeElement).toBe(
      statusLine(root, "1 atendimento. Há mais: use Carregar mais.")
    );
    expect(seen(root)).toBe(false);
    expect(visibleText(root)).toContain("Carregar mais");
  });

  it("with no open case, a good read focuses the sentence that says so and shows the next step", async () => {
    const { document, root } = await open([DOWN(), page([])]);

    await press(root);

    expect(reread(root)).toBeUndefined();
    expect(document.activeElement).toBe(
      statusLine(root, "Nenhum atendimento de privacidade aberto.")
    );
    expect(
      allElements(root).some(
        (element) =>
          element.getAttribute("href") === "/privacidade/novo" &&
          !element.hasAttribute("hidden")
      )
    ).toBe(true);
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

    expect(listCalls(calls)).toHaveLength(2);
    expect(reread(root)).toBe(button);
    expect(button?.getAttribute("aria-disabled")).toBe("true");

    release(page(["a1"]));
    await flush();
    expect(listCalls(calls)).toHaveLength(2);
    expect(reread(root)).toBeUndefined();
    expect(dataRows(root)).toHaveLength(1);
  });

  it("shows when the answer has no cases", async () => {
    const { root } = await open([json({ next: null })]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(seen(root)).toBe(true);
  });

  it("shows when the network fails", async () => {
    const { root } = await open([new Error("offline")]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(seen(root)).toBe(true);
  });

  it("on the closed tab, the read again asks for the same filter", async () => {
    const { calls, root } = await open([DOWN(), page(["a1"])], "fechados");

    await press(root);

    expect(listCalls(calls).map((call) => call.path)).toEqual([
      "/api/privacy-cases?filter=closed&limit=25",
      "/api/privacy-cases?filter=closed&limit=25",
    ]);
  });

  it.each([
    ["forbidden", () => json({ error: "forbidden" }, 403)],
    ["session", () => accessRedirect()],
  ] as const)("does not show on %s", async (problem, answer) => {
    const { root } = await open([answer()]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT[problem]);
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

  it("does not show when only Carregar mais failed", async () => {
    const { document, root } = await open([page(["a1"], NEXT), DOWN()]);

    buttons(root, "Carregar mais")[0]?.click();
    await flush();

    const alert = alertOf(root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alert);
    expect(reread(root)).toBeUndefined();
    expect(buttons(root, "Carregar mais")).toHaveLength(1);
  });

  it("an automatic failure keeps the focus on the link the operator is on", async () => {
    let release: (answer: Response) => void = () => undefined;
    const held = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const { document, root } = await open([() => held]);
    const [link] = byTag(root, "a");
    if (link === undefined) {
      throw new Error("no link on the screen");
    }
    link.focus();
    release(DOWN());
    await flush();

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(reread(root)).toBeDefined();
    expect(document.activeElement).toBe(link);
  });
});
