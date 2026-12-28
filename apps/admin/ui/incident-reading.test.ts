import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { byTag, FakeElement, visibleText } from "./test-dom";
import { alertOf, json, mount, OWNER, screenContext } from "./test-page";
import type { DeadEventSummary } from "./types";
import { NO_EVENTS } from "./views/incident";

/**
 * What the screen of one falha de envio lets the operator read: where the type of an event may break, and the title of
 * the events only when there are events under it.
 */

const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const TITLE = "Eventos sem entrega";

const eventLine = (eventType: string): DeadEventSummary => ({
  eventId: "0199a0a0-0000-7000-8000-0000000e0001",
  eventType,
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  lastSeenAt: "2026-10-28T13:05:00.000Z",
  occurrences: 3,
  organizationId: "0199a0a0-0000-7000-8000-0000000000a1",
  retriedAt: null,
  retryCount: 0,
  state: "dead",
});

const detail = (events: DeadEventSummary[]) =>
  json({
    events,
    incident: {
      cause: "retries_exhausted",
      firstSeenAt: "2026-10-20T13:05:00.000Z",
      id: INCIDENT,
      kind: "queue_dead_letter",
      lastReference: null,
      lastSeenAt: "2026-10-28T13:05:00.000Z",
      occurrenceCount: 7,
      subject: "email.closure_notice",
    },
    next: null,
  });

const screen = (answer: ReturnType<typeof json>) =>
  mount(
    [answer],
    json({
      ...OWNER,
      capabilities: ["operational_incident:read", "platform:read"],
    }),
    undefined,
    screenContext({ id: INCIDENT, screen: "incidente" })
  );

/** The type cell of the first event, as the pieces between the places where it may break. */
function pieces(root: FakeElement): string[] {
  const [, cell] = byTag(byTag(root, "tbody")[0] as FakeElement, "td");
  const code = byTag(cell as FakeElement, "code")[0] as FakeElement;
  const found = [""];
  for (const node of code.childNodes) {
    if (node instanceof FakeElement) {
      expect(node.tagName).toBe("wbr");
      found.push("");
    } else {
      found[found.length - 1] += node.textContent;
    }
  }
  return found;
}

const titles = (root: FakeElement) =>
  byTag(root, "h3").filter(
    (title) => title.textContent === TITLE && !title.hasAttribute("hidden")
  );

describe("the type of an event without delivery", () => {
  it.each([
    ["billing.payment_confirmed", ["billing.", "payment_", "confirmed"]],
    ["organization.closure-notice", ["organization.", "closure-", "notice"]],
    ["semseparador", ["semseparador"]],
  ])(
    "%s reads whole and breaks only after a dot, underscore or hyphen",
    async (eventType, expected) => {
      const { root } = await screen(detail([eventLine(eventType)]));

      expect(pieces(root)).toEqual(expected);
      expect(pieces(root).join("")).toBe(eventType);
      expect(visibleText(root)).toContain(eventType);
    }
  );
});

describe("the title of the events without delivery", () => {
  it("is there with the table of the events", async () => {
    const { root } = await screen(
      detail([eventLine("billing.payment_confirmed")])
    );

    expect(titles(root)).toHaveLength(1);
  });

  it("is not there when the failure has no event, and the empty line stays", async () => {
    const { root } = await screen(detail([]));

    expect(visibleText(root)).toContain(NO_EVENTS);
    expect(titles(root)).toHaveLength(0);
  });

  it("is not there on the first search, before the answer", async () => {
    const { root } = await mount(
      [() => new Promise<Response>(() => undefined)],
      json({
        ...OWNER,
        capabilities: ["operational_incident:read", "platform:read"],
      }),
      undefined,
      screenContext({ id: INCIDENT, screen: "incidente" })
    );

    expect(titles(root)).toHaveLength(0);
  });

  it("is not there when the read failed", async () => {
    const { root } = await screen(json({ error: "internal_error" }, 500));

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(titles(root)).toHaveLength(0);
  });
});
