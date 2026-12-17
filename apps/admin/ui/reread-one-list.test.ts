import { describe, expect, it } from "vitest";
import { NOT_FIXED_BY_READING, type Problem } from "./api";
import { buttons, type FakeElement } from "./test-dom";
import {
  type Answer,
  accessRedirect,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { DeadEventSummary, OperationalIncidentDetail } from "./types";

const NOW = new Date("2026-11-05T15:00:00.000Z");
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const EVENT = "0199a0a0-0000-7000-8000-0000000e0001";

const HOLDS_REREAD = "Reler as travas";
const PRIVACY_REREAD = "Reler os pedidos";
const INCIDENT_REREAD = "Reler os eventos";

const HOLDS_USER = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "organization:legal_hold"],
};
const PRIVACY_USER = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};
const RETRY_USER = {
  ...OWNER,
  capabilities: [
    "operational_incident:read",
    "operational_incident:retry",
    "platform:read",
  ],
};

const FIRST_READS: readonly [Problem, () => Answer, boolean][] = [
  ["forbidden", () => json({ error: "forbidden" }, 403), false],
  ["session", () => accessRedirect(), false],
  ["not_found", () => json({ error: "not_found" }, 404), false],
  ["network", () => new Error("down"), true],
  ["failed", () => json({ error: "boom" }, 500), true],
];

const isShown = (button: FakeElement | undefined) =>
  button !== undefined && !button.hasAttribute("hidden");

const openHolds = (answers: Answer[]) =>
  mount(
    answers,
    json(HOLDS_USER),
    () => NOW,
    screenContext({ screen: "retencoes" })
  );

const openPrivacy = (answers: Answer[]) =>
  mount(
    answers,
    json(PRIVACY_USER),
    () => NOW,
    screenContext({ listState: "abertos", screen: "privacidade" })
  );

const openIncident = (answers: Answer[]) =>
  mount(
    answers,
    json(RETRY_USER),
    undefined,
    screenContext({ id: INCIDENT, screen: "incidente" })
  );

const eventOf = (): DeadEventSummary => ({
  eventId: EVENT,
  eventType: "billing.payment_confirmed",
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  lastSeenAt: "2026-10-28T13:05:00.000Z",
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
    firstSeenAt: "2026-10-20T13:05:00.000Z",
    id: INCIDENT,
    kind: "queue_dead_letter",
    lastReference: "msg-123.abc:9",
    lastSeenAt: "2026-10-28T13:05:00.000Z",
    occurrenceCount: 7,
    subject: "billing.payment_confirmed",
  },
  next: null,
});

const posts = (calls: { init: RequestInit }[]) =>
  calls.filter((call) => call.init.method === "POST");

describe("uma lista só do que reler não resolve", () => {
  it("is the one list the screens read: forbidden, not_found and session", () => {
    expect([...NOT_FIXED_BY_READING].sort()).toEqual([
      "forbidden",
      "not_found",
      "session",
    ]);
  });

  describe.each(FIRST_READS)(
    "a primeira leitura termina em %s",
    (_problem, answer, offered) => {
      const verdict = offered ? "offers" : "does not offer";

      it(`Travas legais ${verdict} Reler as travas`, async () => {
        const { root } = await openHolds([answer()]);

        expect(isShown(buttons(root, HOLDS_REREAD)[0])).toBe(offered);
      });

      it(`Pedidos de dados ${verdict} Reler os pedidos`, async () => {
        const { root } = await openPrivacy([answer()]);

        expect(isShown(buttons(root, PRIVACY_REREAD)[0])).toBe(offered);
      });
    }
  );
});

describe("Falha de envio: o reenvio recusado por permissão", () => {
  const incidentReread = (root: FakeElement) =>
    buttons(root, INCIDENT_REREAD)[0];

  it("keeps Reler os eventos after an uncertain retry, and the tap only reads", async () => {
    const { calls, root } = await openIncident([
      json(detail()),
      new Error("down"),
      json({ error: "forbidden" }, 403),
      json(detail()),
    ]);

    buttons(root, "Reenviar")[0]?.click();
    await flush();
    expect(isShown(incidentReread(root))).toBe(true);

    buttons(root, "Reenviar")[0]?.click();
    await flush();
    expect(isShown(incidentReread(root))).toBe(true);
    const before = calls.length;
    const retries = posts(calls).length;

    incidentReread(root)?.click();
    await flush();

    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)?.init.method ?? "GET").toBe("GET");
    expect(posts(calls)).toHaveLength(retries);
  });

  it("does not show the button when no earlier retry left a doubt", async () => {
    const { root } = await openIncident([
      json(detail()),
      json({ error: "forbidden" }, 403),
    ]);

    buttons(root, "Reenviar")[0]?.click();
    await flush();

    expect(isShown(incidentReread(root))).toBe(false);
  });

  it("takes the button away when the session ended", async () => {
    const { root } = await openIncident([
      json(detail()),
      new Error("down"),
      accessRedirect(),
    ]);

    buttons(root, "Reenviar")[0]?.click();
    await flush();
    expect(isShown(incidentReread(root))).toBe(true);

    buttons(root, "Reenviar")[0]?.click();
    await flush();

    expect(isShown(incidentReread(root))).toBe(false);
  });
});
