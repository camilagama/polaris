import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons, byTag, type FakeElement } from "./test-dom";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { DeadEventSummary, OperationalIncidentDetail } from "./types";

const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const EVENT = "0199a0a0-0000-7000-8000-0000000e0001";
const OTHER_EVENT = "0199a0a0-0000-7000-8000-0000000e0002";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const FIRST = "2026-10-20T13:05:00.000Z";
const LAST = "2026-10-28T13:05:00.000Z";
const WITH_RETRY = {
  ...OWNER,
  capabilities: [
    "operational_incident:read",
    "operational_incident:retry",
    "platform:read",
  ],
};

function eventOf(overrides: Partial<DeadEventSummary> = {}): DeadEventSummary {
  return {
    eventId: EVENT,
    eventType: "billing.payment_confirmed",
    firstSeenAt: FIRST,
    lastSeenAt: LAST,
    occurrences: 3,
    organizationId: STORE,
    retriedAt: null,
    retryCount: 0,
    state: "dead",
    ...overrides,
  };
}

function detail(
  events: DeadEventSummary[] = [eventOf()],
  next: string | null = null
): OperationalIncidentDetail {
  return {
    events,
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
  };
}

const detailScreen = (answers: Answer[]) =>
  mount(
    answers,
    json(WITH_RETRY),
    undefined,
    screenContext({ id: INCIDENT, screen: "incidente" })
  );

const rowsOf = (root: FakeElement) =>
  byTag(root, "tbody").flatMap((body) => byTag(body, "tr"));

const rowOfEvent = (root: FakeElement, eventId: string) =>
  rowsOf(root).find((row) => row.textContent.includes(eventId));

const lineOf = (root: FakeElement, eventId: string) =>
  byTag(rowOfEvent(root, eventId) as FakeElement, "p").find(
    (element) => element.getAttribute("role") === "status"
  );

const retryButton = (root: FakeElement, eventId: string) =>
  byTag(rowOfEvent(root, eventId) as FakeElement, "button")[0];

describe("the sentence of a read that finds no network", () => {
  it("says the network sentence, and not the retry one, when the screen opens", async () => {
    const { root } = await detailScreen([new Error("down")]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
  });

  it("says the network sentence when Carregar mais finds no network", async () => {
    const { root } = await detailScreen([
      json(detail([eventOf()], OTHER_EVENT)),
      new Error("down"),
    ]);

    buttons(root, "Carregar mais")[0]?.click();
    await flush();

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(rowsOf(root)).toHaveLength(1);
  });

  it("keeps the result of a confirmed retry and says the network sentence when the list cannot be read again", async () => {
    const { root } = await detailScreen([
      json(detail()),
      json({ result: "retried" }),
      new Error("down"),
    ]);

    retryButton(root, EVENT)?.click();
    await flush();

    expect(lineOf(root, EVENT)?.textContent).toContain("Reenviado às 12:07.");
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
  });
});
