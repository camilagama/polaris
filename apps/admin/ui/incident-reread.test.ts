import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { allElements, buttons, byTag, type FakeElement } from "./test-dom";
import {
  type Answer,
  alertOf,
  type Call,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { DeadEventSummary, OperationalIncidentDetail } from "./types";
import { INCIDENT_NOT_FOUND } from "./views/incident";

const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const EVENT = "0199a0a0-0000-7000-8000-0000000e0001";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const FIRST = "2026-10-20T13:05:00.000Z";
const LAST = "2026-10-28T13:05:00.000Z";
const REREAD = "Reler os eventos";
const WITH_RETRY = {
  ...OWNER,
  capabilities: [
    "operational_incident:read",
    "operational_incident:retry",
    "platform:read",
  ],
};

const eventOf = (): DeadEventSummary => ({
  eventId: EVENT,
  eventType: "billing.payment_confirmed",
  firstSeenAt: FIRST,
  lastSeenAt: LAST,
  occurrences: 3,
  organizationId: STORE,
  retriedAt: null,
  retryCount: 0,
  state: "dead",
});

const detail = (next: string | null = null): OperationalIncidentDetail => ({
  events: [eventOf()],
  incident: {
    cause: "retries_exhausted",
    firstSeenAt: FIRST,
    id: INCIDENT,
    kind: "queue_dead_letter",
    lastReference: "msg-123.abc:9",
    lastSeenAt: LAST,
    occurrenceCount: 7,
    subject: "billing.payment_confirmed",
  },
  next,
});

const open = (answers: Answer[], id: string | null = INCIDENT) =>
  mount(
    answers,
    json(WITH_RETRY),
    undefined,
    screenContext({ id, screen: "incidente" })
  );

const rereadOf = (root: FakeElement) => buttons(root, REREAD)[0];

const isShown = (button: FakeElement | undefined) =>
  button !== undefined && !button.hasAttribute("hidden");

const reads = (calls: Call[]) =>
  calls.filter((call) => call.path.startsWith("/api/operational-incidents/"));

const posts = (calls: Call[]) =>
  calls.filter((call) => call.init.method === "POST");

const statusLine = (root: FakeElement) =>
  allElements(byTag(root, "section")[0] as FakeElement)
    .find((element) => element.getAttribute("class") === "notice")
    ?.children.find((element) => element.getAttribute("role") === "status");

const deferred = () => {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
};

describe("Falha de envio: Reler os eventos", () => {
  it("offers the button when the first read finds no network, and one tap reads once, shows the events and moves the focus to the count", async () => {
    const { calls, document, root } = await open([
      new Error("down"),
      json(detail()),
    ]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    const button = rereadOf(root);
    expect(isShown(button)).toBe(true);
    const before = reads(calls).length;

    button?.click();
    await flush();

    expect(reads(calls)).toHaveLength(before + 1);
    expect(isShown(button)).toBe(false);
    expect(byTag(root, "tbody")[0]?.textContent).toContain(EVENT);
    const line = statusLine(root);
    expect(line?.textContent).toBe("1 evento.");
    expect(document.activeElement === line).toBe(true);
  });

  it("keeps the button and puts the focus on the alert when the read fails again", async () => {
    const { document, root } = await open([
      new Error("down"),
      new Error("down again"),
    ]);

    rereadOf(root)?.click();
    await flush();

    expect(isShown(rereadOf(root))).toBe(true);
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.network);
    expect(document.activeElement === alert).toBe(true);
  });

  it("keeps the button on screen, disabled, while it reads, and a second tap does nothing", async () => {
    const slow = deferred();
    const { calls, root } = await open([new Error("down"), slow.answer]);
    const button = rereadOf(root);
    const before = reads(calls).length;

    button?.click();
    await flush();
    button?.click();
    await flush();

    expect(reads(calls)).toHaveLength(before + 1);
    expect(isShown(button)).toBe(true);
    expect(button?.getAttribute("aria-disabled")).toBe("true");

    slow.release(json(detail()));
    await flush();

    expect(isShown(button)).toBe(false);
    expect(button?.getAttribute("aria-disabled")).toBe("false");
  });

  it("offers the button when a confirmed retry cannot read the list again, and the tap sends no retry", async () => {
    const { calls, root } = await open([
      json(detail()),
      json({ result: "retried" }),
      new Error("down"),
      json(detail()),
    ]);
    expect(isShown(rereadOf(root))).toBe(false);

    buttons(root, "Reenviar")[0]?.click();
    await flush();

    const line = byTag(root, "p").find((element) =>
      element.textContent.includes("Reenviado às")
    );
    expect(line?.textContent).toContain("Reenviado às 12:07.");
    expect(isShown(rereadOf(root))).toBe(true);
    const retries = posts(calls).length;

    rereadOf(root)?.click();
    await flush();

    expect(posts(calls)).toHaveLength(retries);
    expect(isShown(rereadOf(root))).toBe(false);
  });

  it("offers the button when the first read answers something that is not an incident", async () => {
    const { root } = await open([json({})]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(isShown(rereadOf(root))).toBe(true);
  });

  it("keeps the button when Carregar mais fails after a retry whose list could not be read again", async () => {
    const { root } = await open([
      json(detail("cursor-1")),
      json({ result: "retried" }),
      new Error("down"),
      new Error("down again"),
    ]);

    buttons(root, "Reenviar")[0]?.click();
    await flush();
    expect(isShown(rereadOf(root))).toBe(true);

    buttons(root, "Carregar mais")[0]?.click();
    await flush();

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(isShown(rereadOf(root))).toBe(true);
  });

  it("does not offer the button when the incident was not found", async () => {
    const { root } = await open([json({ error: "not_found" }, 404)]);

    expect(alertOf(root)?.textContent).toBe(INCIDENT_NOT_FOUND);
    expect(isShown(rereadOf(root))).toBe(false);
  });

  it("does not offer the button when the screen has no ID", async () => {
    const { root } = await open([], null);

    expect(alertOf(root)?.textContent).toBe(INCIDENT_NOT_FOUND);
    expect(isShown(rereadOf(root))).toBe(false);
  });

  it("does not offer the button when only Carregar mais failed", async () => {
    const { root } = await open([json(detail("cursor-1")), new Error("down")]);

    buttons(root, "Carregar mais")[0]?.click();
    await flush();

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(isShown(rereadOf(root))).toBe(false);
    expect(isShown(buttons(root, "Carregar mais")[0])).toBe(true);
  });
});
