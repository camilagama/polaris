import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { allElements, buttons, type FakeElement } from "./test-dom";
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
import { RETRY_UNKNOWN } from "./views/incident";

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

const detail = (): OperationalIncidentDetail => ({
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
  next: null,
});

const open = (answers: Answer[]) =>
  mount(
    answers,
    json(WITH_RETRY),
    undefined,
    screenContext({ id: INCIDENT, screen: "incidente" })
  );

const rereadOf = (root: FakeElement) => buttons(root, REREAD)[0];

const isShown = (button: FakeElement | undefined) =>
  button !== undefined && !button.hasAttribute("hidden");

const posts = (calls: Call[]) =>
  calls.filter((call) => call.init.method === "POST");

const reads = (calls: Call[]) =>
  calls.filter(
    (call) =>
      call.init.method !== "POST" &&
      call.path.startsWith("/api/operational-incidents/")
  );

const sender = (root: FakeElement) =>
  allElements(root).find(
    (element) =>
      element.tagName === "button" &&
      element.getAttribute("aria-label") === `Reenviar o evento ${EVENT}`
  );

const retryOnce = async (answer: Answer, rest: Answer[] = []) => {
  const screen = await open([json(detail()), answer, ...rest]);
  sender(screen.root)?.click();
  await flush();
  return screen;
};

describe("Falha de envio: reenvio sem confirmação", () => {
  it.each([
    ["500", json({ error: "internal_error" }, 500)],
    ["502", json({ error: "x" }, 502)],
    ["503", json({ error: "x" }, 503)],
    ["504", json({ error: "x" }, 504)],
    ["200 with a result of no known kind", json({ result: "deleted" })],
    ["no network", new Error("down")],
  ])(
    "says it could not confirm and offers Reler os eventos after a %s, with the focus on the alert and one POST",
    async (_name, answer) => {
      const { calls, document, root } = await retryOnce(answer);

      const alert = alertOf(root);
      expect(alert?.textContent).toBe(RETRY_UNKNOWN);
      expect(document.activeElement === alert).toBe(true);
      expect(isShown(rereadOf(root))).toBe(true);
      expect(posts(calls)).toHaveLength(1);
    }
  );

  it("reads and never sends again with that button, and hides it once the read is good", async () => {
    const { calls, root } = await retryOnce(json({ error: "x" }, 503), [
      json(detail()),
    ]);
    const readsBefore = reads(calls).length;

    rereadOf(root)?.click();
    await flush();

    expect(reads(calls)).toHaveLength(readsBefore + 1);
    expect(posts(calls)).toHaveLength(1);
    expect(isShown(rereadOf(root))).toBe(false);
  });

  it("keeps the button and the plain read sentence when that read finds the Admin unavailable", async () => {
    const { root } = await retryOnce(json({ error: "x" }, 500), [
      json({ error: "x" }, 503),
    ]);

    rereadOf(root)?.click();
    await flush();

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(isShown(rereadOf(root))).toBe(true);
  });

  it.each([
    ["403", json({ error: "forbidden" }, 403), PROBLEM_TEXT.forbidden],
    ["429", json({ error: "rate_limited" }, 429), PROBLEM_TEXT.rate_limited],
    ["400", json({ error: "invalid_request" }, 400), PROBLEM_TEXT.failed],
  ])(
    "keeps the sentence of a %s and offers no button",
    async (_name, answer, text) => {
      const { root } = await retryOnce(answer);

      expect(alertOf(root)?.textContent).toBe(text);
      expect(isShown(rereadOf(root))).toBe(false);
    }
  );

  it("keeps the button after an uncertain retry when the next retry is refused with 403", async () => {
    const { root } = await retryOnce(json({ error: "x" }, 500), [
      json({ error: "forbidden" }, 403),
    ]);
    expect(isShown(rereadOf(root))).toBe(true);

    sender(root)?.click();
    await flush();

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.forbidden);
    expect(isShown(rereadOf(root))).toBe(true);
  });

  it("opens with a 503 on the read and keeps the sentence of today", async () => {
    const { root } = await open([json({ error: "x" }, 503)]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(isShown(rereadOf(root))).toBe(true);
  });
});
