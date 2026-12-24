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
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { OperationalIncidentSummary } from "./types";

/**
 * Falhas de envio at its edges: what stays on screen while it reads and after a read that failed, one read per
 * touch, a subject that is hostile or too long, and a body that is not the list.
 */

const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const OVERRIDE = "\u202E";

const incident = (
  overrides: Partial<OperationalIncidentSummary> = {}
): OperationalIncidentSummary => ({
  cause: "retries_exhausted",
  deadEvents: 2,
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  id: INCIDENT,
  kind: "queue_dead_letter",
  lastReference: null,
  lastSeenAt: "2026-10-28T13:05:00.000Z",
  occurrenceCount: 7,
  subject: "billing.payment_confirmed",
  ...overrides,
});

const listOf = (next: string | null = null, one = incident()) =>
  json({ incidents: [one], next });

const FAILURE = () => json({ error: "internal_error" }, 500);

function held() {
  let release: (answer: Response) => void = () => undefined;
  const promise = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const answer: Answer = () => promise;
  return { answer, release: (response: Response) => release(response) };
}

const screen = (answers: Answer[]) =>
  mount(
    answers,
    json({
      ...OWNER,
      capabilities: ["operational_incident:read", "platform:read"],
    }),
    undefined,
    screenContext({ screen: "incidentes" })
  );

const button = (root: FakeElement, text: string) =>
  buttons(root, text)[0] as FakeElement;

const rows = (root: FakeElement) =>
  byTag(root, "tbody").flatMap((body) => byTag(body, "tr"));

const table = (root: FakeElement) => byTag(root, "table")[0] as FakeElement;

const statusText = (root: FakeElement) =>
  allElements(root)
    .filter((element) => element.getAttribute("role") === "status")
    .map((element) => element.textContent)
    .join("");

describe("Falhas de envio at its edges", () => {
  it("cuts a long subject and shows a bidi control as a mark, in the cell and in the name of the link", async () => {
    const subject = `a${OVERRIDE}${"b".repeat(200)}`;
    const { root } = await screen([listOf(null, incident({ subject }))]);

    const shown = byTag(root, "code")[0]?.textContent ?? "";
    const named = byTag(root, "a")[0]?.getAttribute("aria-label") ?? "";

    expect(shown).toBe(`a\uFFFD${"b".repeat(78)}…`);
    expect(named.endsWith(`, a\uFFFD${"b".repeat(78)}…`)).toBe(true);
  });

  it("puts a dash where there is no link to make", async () => {
    const { root } = await screen([listOf(null, incident({ id: "nope" }))]);

    expect(byTag(root, "td").at(-1)?.textContent).toBe("—");
  });

  it("moves the focus to the problem of a read the operator asked for", async () => {
    const { document, root } = await screen([listOf(), FAILURE()]);
    const reload = button(root, "Atualizar");
    reload.focus();

    reload.click();
    await flush();

    expect(document.activeElement?.getAttribute("role")).toBe("alert");
  });

  it("leaves no empty table nor a Carregar mais after a new read that failed", async () => {
    const { root } = await screen([listOf(INCIDENT), FAILURE()]);
    expect(button(root, "Carregar mais").hasAttribute("hidden")).toBe(false);

    button(root, "Atualizar").click();
    await flush();

    expect(table(root).hasAttribute("hidden")).toBe(true);
    expect(button(root, "Carregar mais").hasAttribute("hidden")).toBe(true);
  });

  it("says it is reading, with both buttons off, and reads once however often Atualizar is touched", async () => {
    const again = held();
    const { calls, root } = await screen([listOf(), again.answer]);

    button(root, "Atualizar").click();
    button(root, "Atualizar").click();
    await flush();

    expect(calls).toHaveLength(3);
    expect(statusText(root)).toBe("Buscando falhas de envio…");
    expect(
      ["Atualizar", "Carregar mais"].map((name) =>
        button(root, name).getAttribute("aria-disabled")
      )
    ).toEqual(["true", "true"]);
    again.release(listOf());
    await flush();
    expect(rows(root)).toHaveLength(1);
  });

  it("adds the next page once however often Carregar mais is touched", async () => {
    const second = held();
    const { calls, root } = await screen([listOf(INCIDENT), second.answer]);

    button(root, "Carregar mais").click();
    button(root, "Carregar mais").click();
    await flush();

    expect(calls).toHaveLength(3);
    second.release(listOf());
    await flush();
    expect(rows(root)).toHaveLength(2);
  });

  it("says the Admin failed when the answer has no list", async () => {
    const { root } = await screen([json({ next: null })]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(visibleText(root)).not.toContain("Buscando");
  });
});
