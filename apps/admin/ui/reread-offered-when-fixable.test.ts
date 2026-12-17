import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT, type Problem } from "./api";
import { buttons, type FakeElement } from "./test-dom";
import {
  type Answer,
  alertOf,
  type Call,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

const NOW = new Date("2026-11-05T15:00:00.000Z");
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const INCIDENT = "0199a0a0-0000-7000-8000-00000000f00d";
const EVENT = "0199a0a0-0000-7000-8000-0000000e0001";

type Status = 429 | 500 | 503;

const FIRST_READS: Readonly<Record<Status, [Problem, () => Answer]>> = {
  429: ["rate_limited", () => json({ error: "rate_limited" }, 429)],
  500: ["failed", () => json({ error: "boom" }, 500)],
  503: ["unavailable", () => json({ error: "unavailable" }, 503)],
};

const WITH_INCIDENTS = {
  ...OWNER,
  capabilities: [
    "operational_incident:read",
    "operational_incident:retry",
    "platform:read",
  ],
};
const WITH_HOLDS = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "organization:legal_hold"],
};
const WITH_PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const incidentDetail = () => ({
  events: [
    {
      eventId: EVENT,
      eventType: "billing.payment_confirmed",
      firstSeenAt: "2026-10-20T13:05:00.000Z",
      lastSeenAt: "2026-10-28T13:05:00.000Z",
      occurrences: 3,
      organizationId: STORE,
      retriedAt: null,
      retryCount: 0,
      state: "dead",
    },
  ],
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

const storeCases = () =>
  json({
    cases: [
      {
        id: "c1",
        kind: "support",
        openedAt: "2026-10-28T13:05:00.000Z",
        organizationId: STORE,
        reason: "Dono pediu ajuda com o estoque",
        status: "open",
      },
    ],
    next: null,
  });

const legalHolds = () =>
  json({
    dueForReview: 0,
    holds: [
      {
        id: "hold-a1",
        organizationId: STORE,
        placedAt: "2026-10-01T15:00:00.000Z",
        placedBy: OWNER.principal.id,
        reviewAt: "2026-11-01T15:00:00.000Z",
        reviewDue: false,
        supportCaseId: "0199a0a0-0000-7000-8000-00000000c0de",
      },
    ],
    next: null,
  });

const privacyCases = () =>
  json({
    cases: [
      {
        dueAt: "2026-11-14T15:00:00.000Z",
        dueInDays: 9,
        id: "p1",
        openedAt: "2026-10-30T15:00:00.000Z",
        organizationId: STORE,
        organizationName: "Loja da Ana",
        overdue: false,
        requesterKind: "data_subject",
        requestType: "deletion",
        stage: "role_determined",
        status: "open",
      },
    ],
    next: null,
  });

interface Screen {
  goodRead: () => Response;
  label: string;
  name: string;
  open: (first: Answer, later: Answer) => ReturnType<typeof mount>;
  reads: (calls: Call[]) => Call[];
  statuses: readonly Status[];
}

const SCREENS: readonly Screen[] = [
  {
    goodRead: () => json(incidentDetail()),
    label: "Reler os eventos",
    name: "Falha de envio",
    open: (first, later) =>
      mount(
        [first, later],
        json(WITH_INCIDENTS),
        undefined,
        screenContext({ id: INCIDENT, screen: "incidente" })
      ),
    reads: (calls) =>
      calls.filter((call) =>
        call.path.startsWith("/api/operational-incidents/")
      ),
    statuses: [429, 500, 503],
  },
  {
    goodRead: storeCases,
    label: "Reler os atendimentos",
    name: "Atendimentos desta loja",
    open: (first, later) =>
      mount(
        [first, json(diagnostics({ id: STORE })), later],
        json(OWNER),
        undefined,
        screenContext({ id: STORE, screen: "loja" })
      ),
    reads: (calls) =>
      calls.filter((call) => call.path.startsWith("/api/support-cases")),
    statuses: [429, 500],
  },
  {
    goodRead: legalHolds,
    label: "Reler as travas",
    name: "Travas legais",
    open: (first, later) =>
      mount(
        [first, later],
        json(WITH_HOLDS),
        () => NOW,
        screenContext({ screen: "retencoes" })
      ),
    reads: (calls) =>
      calls.filter((call) => call.path.startsWith("/api/legal-holds")),
    statuses: [429],
  },
  {
    goodRead: privacyCases,
    label: "Reler os pedidos",
    name: "Pedidos de dados",
    open: (first, later) =>
      mount(
        [first, later],
        json(WITH_PRIVACY),
        () => NOW,
        screenContext({ listState: "abertos", screen: "privacidade" })
      ),
    reads: (calls) =>
      calls.filter((call) => call.path.startsWith("/api/privacy-cases?")),
    statuses: [429],
  },
];

const isShown = (button: FakeElement | undefined) =>
  button !== undefined && !button.hasAttribute("hidden");

describe("o que reler resolve", () => {
  describe.each(SCREENS)("$name", (screen) => {
    it.each(screen.statuses)(
      "a first read that ends in %s says the sentence of that reason, offers the button, and one tap reads once and hides it",
      async (status) => {
        const [problem, failure] = FIRST_READS[status];
        const { calls, root } = await screen.open(failure(), screen.goodRead());

        expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT[problem]);
        const [button] = buttons(root, screen.label);
        expect(isShown(button)).toBe(true);
        const before = screen.reads(calls).length;

        button?.click();
        await flush();

        expect(screen.reads(calls)).toHaveLength(before + 1);
        expect(isShown(buttons(root, screen.label)[0])).toBe(false);
        expect(alertOf(root)).toBeUndefined();
      }
    );
  });
});
