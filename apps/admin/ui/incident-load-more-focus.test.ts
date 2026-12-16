import { describe, expect, it } from "vitest";
import { allElements, buttons, byTag, type FakeElement } from "./test-dom";
import { flush, json, mount, OWNER, screenContext } from "./test-page";
import type { DeadEventSummary, OperationalIncidentDetail } from "./types";

const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const EVENT = "0199a0a0-0000-7000-8000-0000000e0001";
const OTHER_EVENT = "0199a0a0-0000-7000-8000-0000000e0002";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NO_BUTTON_EVENT = "not-a-uuid";
const SECOND_NO_BUTTON_EVENT = "also-not-a-uuid";
const FIRST = "2026-10-20T13:05:00.000Z";
const LAST = "2026-10-28T13:05:00.000Z";
const MORE = "cursor-1";

const CAN_RETRY = {
  ...OWNER,
  capabilities: [
    "operational_incident:read",
    "operational_incident:retry",
    "platform:read",
  ],
};
const READ_ONLY = {
  ...OWNER,
  capabilities: ["operational_incident:read", "platform:read"],
};

const eventOf = (eventId: string): DeadEventSummary => ({
  eventId,
  eventType: "billing.payment_confirmed",
  firstSeenAt: FIRST,
  lastSeenAt: LAST,
  occurrences: 3,
  organizationId: STORE,
  retriedAt: null,
  retryCount: 0,
  state: "dead",
});

const page = (
  eventIds: string[],
  next: string | null = null
): OperationalIncidentDetail => ({
  events: eventIds.map(eventOf),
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

const open = (answers: Response[], operator: typeof CAN_RETRY = CAN_RETRY) =>
  mount(
    answers,
    json(operator),
    undefined,
    screenContext({ id: INCIDENT, screen: "incidente" })
  );

const statusLine = (root: FakeElement): FakeElement => {
  const section = byTag(root, "section")[0] as FakeElement;
  const notice = allElements(section).find(
    (element) => element.getAttribute("class") === "notice"
  );
  const found = notice?.children.find(
    (element) => element.getAttribute("role") === "status"
  );
  if (found === undefined) {
    throw new Error("no status line");
  }
  return found;
};

const rowOf = (root: FakeElement, eventId: string): FakeElement => {
  const found = byTag(root, "tbody")
    .flatMap((body) => byTag(body, "tr"))
    .find((row) => row.textContent.includes(eventId));
  if (found === undefined) {
    throw new Error(`no row for ${eventId}`);
  }
  return found;
};

const loadMore = async (root: FakeElement) => {
  const more = buttons(root, "Carregar mais")[0] as FakeElement;
  more.click();
  await flush();
  return more;
};

describe("Falha de envio: Carregar mais", () => {
  it("puts the focus on the count line when the last page has no button and Carregar mais is gone", async () => {
    const { document, root } = await open([
      json(page([EVENT], MORE)),
      json(page([NO_BUTTON_EVENT])),
    ]);

    const more = await loadMore(root);

    expect(more.hasAttribute("hidden")).toBe(true);
    const line = statusLine(root);
    expect(document.activeElement === line).toBe(true);
    expect(line.textContent).toBe("2 eventos.");
  });

  it("puts the focus on the count line when the last page is empty", async () => {
    const { document, root } = await open([
      json(page([EVENT], MORE)),
      json(page([])),
    ]);

    await loadMore(root);

    const line = statusLine(root);
    expect(document.activeElement === line).toBe(true);
    expect(line.textContent).toBe("1 evento.");
  });

  it("puts the focus on the count line when an operator without the retry capability loads the last page", async () => {
    const { document, root } = await open(
      [json(page([EVENT], MORE)), json(page([OTHER_EVENT]))],
      READ_ONLY
    );

    await loadMore(root);

    const line = statusLine(root);
    expect(document.activeElement === line).toBe(true);
    expect(line.textContent).toBe("2 eventos.");
  });

  it("puts the focus on the button of the first new row", async () => {
    const { document, root } = await open([
      json(page([EVENT], MORE)),
      json(page([OTHER_EVENT])),
    ]);

    await loadMore(root);

    const [button] = byTag(rowOf(root, OTHER_EVENT), "button");
    expect(button).toBeDefined();
    expect(document.activeElement === button).toBe(true);
    expect(statusLine(root).textContent).toBe("2 eventos.");
  });

  it("skips the new rows with no button to reach the first one that has it", async () => {
    const { document, root } = await open([
      json(page([EVENT], MORE)),
      json(page([NO_BUTTON_EVENT, SECOND_NO_BUTTON_EVENT, OTHER_EVENT])),
    ]);

    await loadMore(root);

    expect(byTag(rowOf(root, NO_BUTTON_EVENT), "button")).toHaveLength(0);
    const [button] = byTag(rowOf(root, OTHER_EVENT), "button");
    expect(document.activeElement === button).toBe(true);
    expect(statusLine(root).textContent).toBe("4 eventos.");
  });

  it("keeps the focus on Carregar mais while there are more pages and the new rows have no button", async () => {
    const { document, root } = await open([
      json(page([EVENT], MORE)),
      json(page([NO_BUTTON_EVENT], "cursor-2")),
    ]);

    const more = await loadMore(root);

    expect(more.hasAttribute("hidden")).toBe(false);
    expect(document.activeElement === more).toBe(true);
    expect(statusLine(root).textContent).toBe(
      "2 eventos. Há mais: use Carregar mais."
    );
  });
});
