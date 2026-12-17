import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  buttons,
  byId,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  accessRedirect,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type {
  OperationalIncidentPage,
  PrivacyCasePage,
  SupportCasePage,
} from "./types";

/**
 * "Contar de novo" in Início: a count that failed can be asked again without reloading the page, only the lists that
 * failed are asked, and the lists that were counted stay on the screen.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const PRIVACY_CASE = "0199a0a0-0000-7000-8000-00000000d0de";
const INCIDENT = "0199a0a0-0000-7000-8000-00000000e0de";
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
const ONLY_CASES = { ...OWNER, capabilities: ["support_case:manage"] };

const DOWN = () => json({ error: "unavailable" }, 503);
const FORBIDDEN = () => json({ error: "forbidden" }, 403);

const privacyPage = (count: number): PrivacyCasePage => ({
  cases: Array.from({ length: count }, () => ({
    dueAt: "2026-11-10T15:00:00.000Z",
    dueInDays: 13,
    id: PRIVACY_CASE,
    openedAt: OPENED_AT,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    overdue: false,
    requesterKind: "data_subject" as const,
    requestType: "deletion" as const,
    stage: "opened" as const,
    status: "open" as const,
  })),
  next: null,
});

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
    id: INCIDENT,
    kind: "webhook",
    lastReference: null,
    lastSeenAt: OPENED_AT,
    occurrenceCount: 3,
    subject: "asaas",
  })),
  next: null,
});

/** An answer the test lets go when it decides. */
function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

const home = (answers: Answer[], who: Record<string, unknown> = EVERYTHING) =>
  mount(answers, json(who), undefined, screenContext({ screen: "inicio" }));

const isShown = (element: FakeElement) => !element.hasAttribute("hidden");

const recountButtons = (root: FakeElement) =>
  buttons(root, RECOUNT).filter(isShown);

const recountButton = (root: FakeElement) => {
  const [button] = buttons(root, RECOUNT);
  if (button === undefined) {
    throw new Error("no Contar de novo on the screen");
  }
  return button;
};

const waitingLines = (root: FakeElement) =>
  byTag(root, "a")
    .filter((link) => link.getAttribute("class") === "waiting-item")
    .map((link) => link.textContent.replace(/\s+/g, " ").trim());

describe("Início: Contar de novo", () => {
  it("asks only the list that failed, shows the items in the usual order and puts the focus on the title", async () => {
    const { calls, document, queue, root } = await home([
      json(privacyPage(1)),
      DOWN(),
      json(incidentsPage(1)),
    ]);
    expect(recountButtons(root)).toHaveLength(1);
    expect(waitingLines(root)).toHaveLength(2);
    queue.push(json(casesPage(1)));
    expect(alertOf(root)?.textContent).toBe(
      `Não foi possível contar os atendimentos abertos. ${PROBLEM_TEXT.unavailable}`
    );
    const before = calls.length;

    const button = recountButton(root);
    button.click();
    await flush();

    expect(calls.slice(before).map((call) => call.init.method)).toEqual([
      "GET",
    ]);
    expect(calls.at(before)?.path.startsWith("/api/support-cases?")).toBe(true);
    expect(waitingLines(root)).toEqual([
      expect.stringContaining("pedido de dados aberto"),
      expect.stringContaining("atendimento de suporte aberto"),
      expect.stringContaining("falha de envio"),
    ]);
    expect(alertOf(root)).toBeUndefined();
    expect(recountButtons(root)).toHaveLength(0);
    expect(document.activeElement).toBe(byId(root, "esperando-titulo"));
    expect(byId(root, "esperando-titulo").getAttribute("tabindex")).toBe("-1");
  });

  it("names only the count that is still missing, keeps the button and takes the focus to the notice", async () => {
    const { calls, document, queue, root } = await home([
      DOWN(),
      DOWN(),
      json(incidentsPage(1)),
    ]);
    expect(alertOf(root)?.textContent).toContain(
      "os pedidos de dados e os atendimentos abertos"
    );
    const before = calls.length;
    queue.push(json(privacyPage(1)), DOWN());

    recountButton(root).click();
    await flush();

    expect(calls.length - before).toBe(2);
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(
      `Não foi possível contar os atendimentos abertos. ${PROBLEM_TEXT.unavailable}`
    );
    expect(document.activeElement).toBe(alert);
    expect(recountButtons(root)).toHaveLength(1);
    expect(recountButton(root).getAttribute("aria-disabled")).toBe("false");
    expect(waitingLines(root)).toHaveLength(2);
  });

  it("says nothing waits when the count that failed comes back empty and nothing else is there", async () => {
    const { queue, root } = await home([DOWN()], ONLY_CASES);
    queue.push(json(casesPage(0)));

    recountButton(root).click();
    await flush();

    expect(visibleText(root)).toContain("Nada esperando por você.");
    expect(visibleText(root)).toContain("Minha conta e permissões");
    expect(alertOf(root)).toBeUndefined();
    expect(recountButtons(root)).toHaveLength(0);
  });

  it("does nothing on a second touch while the count is being read", async () => {
    const { calls, document, queue, root } = await home([DOWN()], ONLY_CASES);
    const read = held();
    queue.push(read.answer);
    const before = calls.length;
    const button = recountButton(root);

    button.click();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(visibleText(root)).toContain("Contando de novo…");
    button.click();
    await flush();
    expect(calls.length - before).toBe(1);
    expect(isShown(button)).toBe(true);

    read.release(json(casesPage(1)));
    await flush();
    expect(calls.length - before).toBe(1);
    expect(document.activeElement).toBe(byId(root, "esperando-titulo"));
  });

  it.each([
    ["forbidden", FORBIDDEN],
    ["session", accessRedirect],
  ])("offers no button when the only failure is %s", async (_name, failure) => {
    const { root } = await home([failure() as Response], ONLY_CASES);

    expect(alertOf(root)).toBeDefined();
    expect(recountButtons(root)).toHaveLength(0);
  });

  it("offers no button when every count is read", async () => {
    const { root } = await home([json(casesPage(1))], ONLY_CASES);

    expect(recountButtons(root)).toHaveLength(0);
    expect(alertOf(root)).toBeUndefined();
  });

  it("does not ask again the list the operator may not read, and keeps naming it", async () => {
    const { calls, queue, root } = await home(
      [FORBIDDEN(), DOWN(), json(incidentsPage(1))],
      EVERYTHING
    );
    expect(recountButtons(root)).toHaveLength(1);
    const before = calls.length;
    queue.push(DOWN());

    recountButton(root).click();
    await flush();

    expect(calls.slice(before)).toHaveLength(1);
    expect(calls.at(before)?.path.startsWith("/api/support-cases?")).toBe(true);
    expect(alertOf(root)?.textContent).toContain(
      "os pedidos de dados e os atendimentos abertos"
    );
  });

  it("takes the button away when, after the count again, only a refused list is left, and keeps its notice", async () => {
    const { calls, queue, root } = await home(
      [DOWN(), FORBIDDEN(), json(incidentsPage(1))],
      EVERYTHING
    );
    expect(recountButtons(root)).toHaveLength(1);
    expect(alertOf(root)?.textContent).toContain(
      "os pedidos de dados e os atendimentos abertos"
    );
    const before = calls.length;
    queue.push(json(privacyPage(1)));

    recountButton(root).click();
    await flush();

    expect(calls.slice(before)).toHaveLength(1);
    expect(calls.at(before)?.path.startsWith("/api/privacy-cases?")).toBe(true);
    expect(alertOf(root)?.textContent).toBe(
      `Não foi possível contar os atendimentos abertos. ${PROBLEM_TEXT.forbidden}`
    );
    expect(recountButtons(root)).toHaveLength(0);
    expect(waitingLines(root)).toEqual([
      expect.stringContaining("pedido de dados aberto"),
      expect.stringContaining("falha de envio"),
    ]);
  });

  it("counts a list whose answer the page cannot read as failed and offers the button", async () => {
    const { root } = await home([
      json({ cases: [null], next: null }),
      json(casesPage(1)),
      json(incidentsPage(0)),
    ]);

    expect(alertOf(root)?.textContent).toContain("os pedidos de dados");
    expect(recountButtons(root)).toHaveLength(1);
    expect(waitingLines(root)).toHaveLength(1);
  });

  it("keeps the focus on the field the operator is in when the automatic count fails", async () => {
    const read = held();
    const { document, root } = await home(
      [read.answer, json(casesPage(0)), json(incidentsPage(0))],
      EVERYTHING
    );
    const field = byId(root, "busca");
    field.focus();

    read.release(DOWN());
    await flush();

    expect(alertOf(root)?.textContent).toContain("os pedidos de dados");
    expect(document.activeElement).toBe(field);
  });
});
