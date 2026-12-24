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
import type { DeadEventSummary } from "./types";

/**
 * One falha de envio at its edges: a reference too long, a body that is not the detail, and a second touch on
 * "Carregar mais" before the page answers.
 */

const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const EVENT = "0199a0a0-0000-7000-8000-0000000e0001";

const EVENT_LINE: DeadEventSummary = {
  eventId: EVENT,
  eventType: "billing.payment_confirmed",
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  lastSeenAt: "2026-10-28T13:05:00.000Z",
  occurrences: 3,
  organizationId: "0199a0a0-0000-7000-8000-0000000000a1",
  retriedAt: null,
  retryCount: 0,
  state: "dead",
};

const INCIDENT_FACTS = {
  cause: "retries_exhausted",
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  id: INCIDENT,
  kind: "queue_dead_letter",
  lastReference: null,
  lastSeenAt: "2026-10-28T13:05:00.000Z",
  occurrenceCount: 7,
  subject: "billing.payment_confirmed",
};

const detail = (next: string | null = null) =>
  json({ events: [EVENT_LINE], incident: INCIDENT_FACTS, next });

const screen = (answers: Answer[]) =>
  mount(
    answers,
    json({
      ...OWNER,
      capabilities: ["operational_incident:read", "platform:read"],
    }),
    undefined,
    screenContext({ id: INCIDENT, screen: "incidente" })
  );

const more = (root: FakeElement) =>
  buttons(root, "Carregar mais")[0] as FakeElement;

describe("one falha de envio at its edges", () => {
  it("cuts a reference of more than 200 characters", async () => {
    const { root } = await screen([
      json({
        events: [],
        incident: { ...INCIDENT_FACTS, lastReference: "r".repeat(250) },
        next: null,
      }),
    ]);

    expect(byTag(root, "code").at(-1)?.textContent).toBe(`${"r".repeat(200)}…`);
  });

  it.each([
    ["has no events", { incident: INCIDENT_FACTS, next: null }],
    [
      "has no subject",
      {
        events: [],
        incident: { ...INCIDENT_FACTS, subject: undefined },
        next: null,
      },
    ],
    [
      "has an event with no ID",
      {
        events: [{ ...EVENT_LINE, eventId: undefined }],
        incident: INCIDENT_FACTS,
        next: null,
      },
    ],
  ])("says the Admin failed when the answer %s", async (_name, body) => {
    const { root } = await screen([json(body)]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
  });

  it("adds the next page of events once however often Carregar mais is touched", async () => {
    let release: (answer: Response) => void = () => undefined;
    const second = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const { calls, root } = await screen([detail(EVENT), () => second]);

    more(root).click();
    more(root).click();
    await flush();

    expect(calls).toHaveLength(3);
    release(detail());
    await flush();
    expect(byTag(byTag(root, "tbody")[0] as FakeElement, "tr")).toHaveLength(2);
  });
});
