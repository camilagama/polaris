import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons, type FakeElement } from "./test-dom";
import {
  accessRedirect,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { OperationalIncidentPage, SupportCasePage } from "./types";

/**
 * "Contar de novo" only asks again the lists whose failure reading can fix: the same rule that shows the button.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const OPENED_AT = "2026-10-28T13:05:00.000Z";
const RECOUNT = "Contar de novo";

const EVERYTHING = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "operational_incident:read",
  ],
};

const DOWN = () => json({ error: "unavailable" }, 503);
const FORBIDDEN = () => json({ error: "forbidden" }, 403);

const casesPage = (count: number): SupportCasePage => ({
  cases: Array.from({ length: count }, () => ({
    closedAt: null,
    id: CASE,
    kind: "support" as const,
    openedAt: OPENED_AT,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu ajuda",
    status: "open",
  })),
  next: null,
});

const incidentsPage = (count: number): OperationalIncidentPage => ({
  incidents: Array.from({ length: count }, () => ({
    cause: "provider_down",
    deadEvents: 2,
    firstSeenAt: OPENED_AT,
    id: "0199a0a0-0000-7000-8000-00000000e0de",
    kind: "webhook",
    lastReference: null,
    lastSeenAt: OPENED_AT,
    occurrenceCount: 3,
    subject: "asaas",
  })),
  next: null,
});

const home = (answers: Parameters<typeof mount>[0]) =>
  mount(
    answers,
    json(EVERYTHING),
    undefined,
    screenContext({ screen: "inicio" })
  );

const recountButtons = (root: FakeElement) =>
  buttons(root, RECOUNT).filter((button) => !button.hasAttribute("hidden"));

describe("Início: Contar de novo relê só o que reler resolve", () => {
  it("does not ask again the list whose session ended and keeps naming it", async () => {
    const { calls, queue, root } = await home([
      accessRedirect(),
      DOWN(),
      json(incidentsPage(0)),
    ]);
    expect(recountButtons(root)).toHaveLength(1);
    const before = calls.length;
    queue.push(DOWN());

    recountButtons(root)[0]?.click();
    await flush();

    expect(calls.slice(before)).toHaveLength(1);
    expect(calls.at(before)?.path.startsWith("/api/support-cases?")).toBe(true);
    expect(alertOf(root)?.textContent).toContain(
      "os pedidos de dados e os atendimentos abertos"
    );
  });

  it("hides the button, names only the list without permission and takes the focus to the notice when the other list comes back", async () => {
    const { calls, document, queue, root } = await home([
      FORBIDDEN(),
      DOWN(),
      json(incidentsPage(0)),
    ]);
    expect(recountButtons(root)).toHaveLength(1);
    const before = calls.length;
    queue.push(json(casesPage(1)));

    recountButtons(root)[0]?.click();
    await flush();

    expect(calls.slice(before)).toHaveLength(1);
    expect(recountButtons(root)).toHaveLength(0);
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(
      `Não foi possível contar os pedidos de dados. ${PROBLEM_TEXT.forbidden}`
    );
    expect(document.activeElement).toBe(alert);
  });
});
