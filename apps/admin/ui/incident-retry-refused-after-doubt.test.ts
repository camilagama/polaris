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

describe("Falha de envio: novo reenvio recusado depois de um reenvio sem confirmação", () => {
  it.each([
    ["429", json({ error: "rate_limited" }, 429), PROBLEM_TEXT.rate_limited],
    ["400", json({ error: "invalid_request" }, 400), PROBLEM_TEXT.failed],
  ])(
    "com %s: mostra a frase da recusa, mantém Reler os eventos à vista e não manda um terceiro POST",
    async (_name, refusal, text) => {
      const { calls, root } = await retryOnce(json({ error: "x" }, 500), [
        refusal,
      ]);
      expect(isShown(rereadOf(root))).toBe(true);

      sender(root)?.click();
      await flush();

      expect(alertOf(root)?.textContent).toBe(text);
      expect(isShown(rereadOf(root))).toBe(true);
      expect(posts(calls)).toHaveLength(2);
    }
  );
});
