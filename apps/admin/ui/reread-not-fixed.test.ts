import { describe, expect, it } from "vitest";
import { NOT_FIXED_BY_READING, PROBLEM_TEXT } from "./api";
import { allElements, buttons, byTag, type FakeElement } from "./test-dom";
import {
  type Answer,
  accessRedirect,
  alertOf,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { DeadEventSummary, OperationalIncidentDetail } from "./types";
import { INCIDENT_NOT_FOUND, RETRY_UNKNOWN } from "./views/incident";

const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const EVENT = "0199a0a0-0000-7000-8000-0000000e0001";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const INCIDENT_REREAD = "Reler os eventos";
const STORE_REREAD = "Reler os atendimentos";
const WITH_RETRY = {
  ...OWNER,
  capabilities: [
    "operational_incident:read",
    "operational_incident:retry",
    "platform:read",
  ],
};

const REFUSALS: readonly [string, () => Answer, string][] = [
  ["forbidden", () => json({ error: "forbidden" }, 403), "forbidden"],
  ["not_found", () => json({ error: "not_found" }, 404), "not_found"],
  ["session", () => accessRedirect(), "session"],
];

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

const openIncident = (answers: Answer[]) =>
  mount(
    answers,
    json(WITH_RETRY),
    undefined,
    screenContext({ id: INCIDENT, screen: "incidente" })
  );

const openStore = ([first, ...later]: Answer[]) =>
  mount(
    [
      ...(first === undefined ? [] : [first]),
      json(diagnostics({ id: STORE })),
      ...later,
    ],
    json(OWNER),
    undefined,
    screenContext({ id: STORE, screen: "loja" })
  );

const isShown = (button: FakeElement | undefined) =>
  button !== undefined && !button.hasAttribute("hidden");

const incidentReread = (root: FakeElement) => buttons(root, INCIDENT_REREAD)[0];
const storeReread = (root: FakeElement) => buttons(root, STORE_REREAD)[0];

const posts = (calls: { init: RequestInit }[]) =>
  calls.filter((call) => call.init.method === "POST");

describe("what reading again does not fix", () => {
  it("lists forbidden, not_found and session", () => {
    expect([...NOT_FIXED_BY_READING].sort()).toEqual([
      "forbidden",
      "not_found",
      "session",
    ]);
  });
});

describe("Falha de envio: Reler os eventos", () => {
  it.each(REFUSALS)(
    "is not offered when the first read ends in %s",
    async (_name, answer) => {
      const { root } = await openIncident([answer()]);

      expect(alertOf(root)).toBeDefined();
      expect(isShown(incidentReread(root))).toBe(false);
    }
  );

  it("is offered when the first read ends in network", async () => {
    const { root } = await openIncident([new Error("down")]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(isShown(incidentReread(root))).toBe(true);
  });

  it.each(REFUSALS.filter(([name]) => name !== "not_found"))(
    "goes away and the focus is on the alert when the read it asked for ends in %s",
    async (_name, answer) => {
      const { document, root } = await openIncident([
        new Error("down"),
        answer(),
      ]);
      expect(isShown(incidentReread(root))).toBe(true);

      incidentReread(root)?.click();
      await flush();

      expect(isShown(incidentReread(root))).toBe(false);
      const alert = alertOf(root);
      expect(alert).toBeDefined();
      expect(document.activeElement === alert).toBe(true);
    }
  );

  it("goes away on a reread that ends in not_found, with the focus on the alert", async () => {
    const { document, root } = await openIncident([
      new Error("down"),
      json({ error: "not_found" }, 404),
    ]);

    incidentReread(root)?.click();
    await flush();

    expect(isShown(incidentReread(root))).toBe(false);
    expect(alertOf(root)?.textContent).toBe(INCIDENT_NOT_FOUND);
    expect(document.activeElement === alertOf(root)).toBe(true);
  });
});

describe("Falha de envio: reenvio sem resposta", () => {
  it("says to read the events, offers the button, and the button only reads", async () => {
    const { calls, root } = await openIncident([
      json(detail()),
      new Error("down"),
      json(detail()),
    ]);
    expect(isShown(incidentReread(root))).toBe(false);

    buttons(root, "Reenviar")[0]?.click();
    await flush();

    expect(alertOf(root)?.textContent).toBe(RETRY_UNKNOWN);
    expect(RETRY_UNKNOWN).toBe(
      "Não deu para confirmar se o evento foi reenviado. Releia os eventos para ver o estado antes de tentar de novo."
    );
    expect(isShown(incidentReread(root))).toBe(true);
    const before = calls.length;
    const retries = posts(calls).length;

    incidentReread(root)?.click();
    await flush();

    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)?.init.method ?? "GET").toBe("GET");
    expect(posts(calls)).toHaveLength(retries);
  });

  it("hides the button and shows the list again after a good read, with the focus on the count", async () => {
    const { document, root } = await openIncident([
      json(detail()),
      new Error("down"),
      json({
        ...detail(),
        events: [
          {
            ...eventOf(),
            retriedAt: "2026-10-28T14:00:00.000Z",
            retryCount: 1,
          },
        ],
      }),
    ]);

    buttons(root, "Reenviar")[0]?.click();
    await flush();
    incidentReread(root)?.click();
    await flush();

    expect(isShown(incidentReread(root))).toBe(false);
    expect(byTag(root, "tbody")[0]?.textContent).toContain("1, o último em");
    const line = allElements(root).find(
      (element) =>
        element.getAttribute("role") === "status" &&
        element.textContent === "1 evento."
    );
    expect(document.activeElement === line).toBe(true);
  });

  it("does not offer the button when the retry answer is refused", async () => {
    const { root } = await openIncident([
      json(detail()),
      json({ error: "forbidden" }, 403),
    ]);

    buttons(root, "Reenviar")[0]?.click();
    await flush();

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.forbidden);
    expect(isShown(incidentReread(root))).toBe(false);
  });
});

describe("Falha de envio: reenvio recusado depois de um reenvio incerto", () => {
  it.each(REFUSALS.filter(([name]) => name !== "not_found"))(
    "takes the button away when the next retry ends in %s",
    async (_name, answer) => {
      const { root } = await openIncident([
        json(detail()),
        new Error("down"),
        answer(),
      ]);

      buttons(root, "Reenviar")[0]?.click();
      await flush();
      expect(isShown(incidentReread(root))).toBe(true);

      buttons(root, "Reenviar")[0]?.click();
      await flush();

      expect(isShown(incidentReread(root))).toBe(false);
    }
  );

  it.each(REFUSALS.filter(([name]) => name !== "not_found"))(
    "takes the button away when Carregar mais ends in %s",
    async (_name, answer) => {
      const { root } = await openIncident([
        json({ ...detail(), next: "cursor-1" }),
        new Error("down"),
        answer(),
      ]);

      buttons(root, "Reenviar")[0]?.click();
      await flush();
      expect(isShown(incidentReread(root))).toBe(true);

      buttons(root, "Carregar mais")[0]?.click();
      await flush();

      expect(isShown(incidentReread(root))).toBe(false);
    }
  );
});

describe("Abertura: Tentar de novo", () => {
  it("is not offered when the identification ends in not_found", async () => {
    const { root } = await mount(
      [],
      json({ error: "not_found" }, 404),
      undefined,
      screenContext({ screen: "configuracoes" })
    );

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.not_found);
    expect(buttons(root, "Tentar de novo")).toEqual([]);
  });
});

describe("Atendimentos desta loja: Reler os atendimentos", () => {
  it.each(REFUSALS)(
    "is not offered when the first read ends in %s",
    async (_name, answer) => {
      const { root } = await openStore([answer()]);

      expect(alertOf(root)).toBeDefined();
      expect(storeReread(root)).toBeUndefined();
    }
  );

  it("is offered when the first read ends in network", async () => {
    const { root } = await openStore([new Error("down")]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(storeReread(root)).toBeDefined();
  });

  it.each(REFUSALS)(
    "goes away and the focus is on the alert when the read it asked for ends in %s",
    async (_name, answer) => {
      const { document, root } = await openStore([new Error("down"), answer()]);
      expect(storeReread(root)).toBeDefined();

      storeReread(root)?.click();
      await flush();

      expect(storeReread(root)).toBeUndefined();
      const alert = alertOf(root);
      expect(alert).toBeDefined();
      expect(document.activeElement === alert).toBe(true);
    }
  );
});
