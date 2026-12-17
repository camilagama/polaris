import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { allElements, buttons, byTag, type FakeElement } from "./test-dom";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import { NO_HOLDS } from "./views/legal-holds";

/**
 * Lojas com trava legal when the first page does not load: "Reler as travas" reads that page again, stays on the
 * screen while it reads and after a new failure, and when it works the focus goes to the sentence with the count.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const REREAD = "Reler as travas";
const MAY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "organization:legal_hold"],
};
const DOWN = () => json({ error: "unavailable" }, 503);
const FIRST_PAGE = "/api/legal-holds?limit=25";

const hold = (reviewDue = false) => ({
  id: "hold-a1",
  organizationId: STORE,
  placedAt: "2026-10-01T15:00:00.000Z",
  placedBy: OWNER.principal.id,
  reviewAt: "2026-11-01T15:00:00.000Z",
  reviewDue,
  supportCaseId: "0199a0a0-0000-7000-8000-00000000c0de",
});

const page = (holds: ReturnType<typeof hold>[], next: string | null = null) =>
  json({
    dueForReview: holds.some((item) => item.reviewDue) ? 1 : 0,
    holds,
    next,
  });

const open = (answers: Answer[], who = MAY) =>
  mount(
    answers,
    json(who),
    () => new Date("2026-11-05T15:00:00.000Z"),
    screenContext({ screen: "retencoes" })
  );

function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

const rereadOf = (root: FakeElement) => buttons(root, REREAD)[0];

const visible = (root: FakeElement, hidden = false) =>
  allElements(root).filter(
    (element) =>
      element.hasAttribute("hidden") === hidden &&
      element.tagName === "button" &&
      element.textContent === REREAD
  );

const statusOf = (root: FakeElement) =>
  allElements(root).find(
    (element) =>
      element.getAttribute("role") === "status" &&
      element.textContent.length > 0
  );

const readsOfFirstPage = (calls: { path: string }[]) =>
  calls.filter((call) => call.path === FIRST_PAGE);

const tap = async (root: FakeElement) => {
  rereadOf(root)?.click();
  await flush();
};

describe("Lojas com trava legal, Reler as travas", () => {
  it("offers the button when the first read fails and a tap reads the first page once, shows the rows once and focuses the count", async () => {
    const { calls, document, root } = await open([
      DOWN(),
      page([hold()], "cursor-2"),
    ]);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(visible(root)).toHaveLength(1);
    expect(rereadOf(root)?.hasAttribute("hidden")).toBe(false);
    expect(rereadOf(root)?.getAttribute("class")).toBe("secondary");
    await tap(root);
    expect(readsOfFirstPage(calls)).toHaveLength(2);
    expect(calls.every((call) => !call.path.includes("after="))).toBe(true);
    expect(byTag(root, "tbody")[0]?.children).toHaveLength(1);
    expect(visible(root)).toHaveLength(0);
    const count = statusOf(root);
    expect(count?.textContent).toBe(
      "1 trava legal. Há mais: use Carregar mais."
    );
    expect(document.activeElement).toBe(count);
  });

  it("focuses the empty-list sentence and shows the next step", async () => {
    const { document, root } = await open([DOWN(), page([])]);
    await tap(root);
    const count = statusOf(root);
    expect(count?.textContent).toBe(NO_HOLDS);
    expect(document.activeElement).toBe(count);
    expect(visible(root)).toHaveLength(0);
    const nextStep = allElements(root).find((element) =>
      element.textContent.startsWith("Quem atende os pedidos de dados")
    );
    expect(nextStep?.hasAttribute("hidden")).toBe(false);
  });

  it("keeps the button and focuses the notice when the second read fails too", async () => {
    const { calls, document, root } = await open([DOWN(), DOWN()]);
    await tap(root);
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alert);
    expect(visible(root)).toHaveLength(1);
    expect(readsOfFirstPage(calls)).toHaveLength(2);
  });

  it("takes the button away when the new read says session", async () => {
    const { root } = await open([DOWN(), json({ error: "unauthorized" }, 401)]);
    expect(visible(root)).toHaveLength(1);
    await tap(root);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.session);
    expect(visible(root)).toHaveLength(0);
    expect(rereadOf(root)?.hasAttribute("hidden")).toBe(true);
  });

  it("lets a third tap read again after two failures", async () => {
    const { calls, root } = await open([DOWN(), DOWN(), page([hold()])]);
    await tap(root);
    expect(rereadOf(root)?.getAttribute("aria-disabled")).toBe("false");
    await tap(root);
    expect(readsOfFirstPage(calls)).toHaveLength(3);
    expect(byTag(root, "tbody")[0]?.children).toHaveLength(1);
    expect(visible(root)).toHaveLength(0);
  });

  it("keeps the button on the screen while it reads, disabled, and two taps make one read", async () => {
    const wait = held();
    const { calls, root } = await open([DOWN(), wait.answer, page([hold()])]);
    const button = rereadOf(root);
    await Promise.all([button?.click(), button?.click()]);
    await flush();
    expect(readsOfFirstPage(calls)).toHaveLength(2);
    expect(visible(root)).toHaveLength(1);
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    wait.release(page([hold()]));
    await flush();
    expect(byTag(root, "tbody")[0]?.children).toHaveLength(1);
    expect(visible(root)).toHaveLength(0);
    expect(readsOfFirstPage(calls)).toHaveLength(2);
  });

  it("offers the button for an answer without holds and shows the pending-review line after the good read", async () => {
    const { root } = await open([
      json({ dueForReview: 1, next: null }),
      page([hold(true)]),
    ]);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(visible(root)).toHaveLength(1);
    await tap(root);
    const text = allElements(root)
      .filter((element) => element.getAttribute("class") === "warning")
      .map((element) => ({
        hidden: element.hasAttribute("hidden"),
        text: element.textContent,
      }));
    expect(text).toEqual([
      {
        hidden: false,
        text: "1 trava está pendente de revisão: ela continua valendo até ser liberada.",
      },
    ]);
  });

  it.each([
    ["forbidden", json({ error: "forbidden" }, 403), PROBLEM_TEXT.forbidden],
    ["session", json({ error: "unauthorized" }, 401), PROBLEM_TEXT.session],
  ])("does not offer the button for %s", async (_name, answer, sentence) => {
    const { root } = await open([answer]);
    expect(alertOf(root)?.textContent).toBe(sentence);
    expect(rereadOf(root)).toBeUndefined();
  });

  it("does not offer the button when only Carregar mais fails", async () => {
    const { document, root } = await open([page([hold()], "cursor-2"), DOWN()]);
    buttons(root, "Carregar mais")[0]?.click();
    await flush();
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alertOf(root));
    expect(rereadOf(root)).toBeUndefined();
    expect(buttons(root, "Carregar mais")[0]?.hasAttribute("hidden")).toBe(
      false
    );
  });

  it("keeps the focus on the link the operator is on when the automatic read fails", async () => {
    const wait = held();
    const { document, root } = await open([wait.answer]);
    const link = document.createElement("a");
    root.append(link);
    link.focus();
    wait.release(DOWN());
    await flush();
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(link);
    expect(visible(root)).toHaveLength(1);
  });
});
