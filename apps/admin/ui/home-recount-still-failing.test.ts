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
import type { OperationalIncidentPage } from "./types";

/**
 * "Contar de novo" when a list the page cannot fix by reading (the session ended) stays in the notice and the other
 * list is still down after the touch: the button stays on the screen and can be touched again.
 */

const OPENED_AT = "2026-10-28T13:05:00.000Z";
const RECOUNT = "Contar de novo";
const CASES_PATH = /^\/api\/support-cases\?/;
const NAMES = "os pedidos de dados e os atendimentos abertos";

const EVERYTHING = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "operational_incident:read",
  ],
};

const DOWN = () => json({ error: "unavailable" }, 503);

const incidentsWithoutDeadEvents = (): OperationalIncidentPage => ({
  incidents: [
    {
      cause: "provider_down",
      deadEvents: 0,
      firstSeenAt: OPENED_AT,
      id: "0199a0a0-0000-7000-8000-00000000e0de",
      kind: "webhook",
      lastReference: null,
      lastSeenAt: OPENED_AT,
      occurrenceCount: 1,
      subject: "asaas",
    },
  ],
  next: null,
});

const homeWithSessionEndedAndOneDown = () =>
  mount(
    [accessRedirect(), DOWN(), json(incidentsWithoutDeadEvents())],
    json(EVERYTHING),
    undefined,
    screenContext({ screen: "inicio" })
  );

const recountButtons = (root: FakeElement) =>
  buttons(root, RECOUNT).filter((button) => !button.hasAttribute("hidden"));

const onlyRecountButton = (root: FakeElement): FakeElement => {
  const [button, ...others] = recountButtons(root);
  if (button === undefined || others.length > 0) {
    throw new Error("expected one visible Contar de novo");
  }
  return button;
};

describe("Início: Contar de novo quando a lista que falta continua fora do ar", () => {
  it("keeps the button on the screen, ready to be touched, with the focus on the notice and not on the page body", async () => {
    const { calls, document, queue, root } =
      await homeWithSessionEndedAndOneDown();
    expect(alertOf(root)?.textContent).toContain(NAMES);
    const button = onlyRecountButton(root);
    button.focus();
    const before = calls.length;
    queue.push(DOWN());

    button.click();
    await flush();

    expect(calls.slice(before).map((call) => call.path)).toEqual([
      expect.stringMatching(CASES_PATH),
    ]);
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(
      `Não foi possível contar ${NAMES}. ${PROBLEM_TEXT.session}`
    );
    expect(onlyRecountButton(root)).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("false");
    expect(document.activeElement).toBe(alert);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).not.toBeNull();
    expect(queue).toHaveLength(0);
  });

  it("asks only the list that is down on a touch after the one that failed again, and keeps the button after it fails once more", async () => {
    const { calls, document, queue, root } =
      await homeWithSessionEndedAndOneDown();
    const button = onlyRecountButton(root);
    queue.push(DOWN(), DOWN());

    button.focus();
    button.click();
    await flush();
    const before = calls.length;
    onlyRecountButton(root).click();
    await flush();

    expect(calls.slice(before).map((call) => call.path)).toEqual([
      expect.stringMatching(CASES_PATH),
    ]);
    expect(calls.slice(before).map((call) => call.init.method)).toEqual([
      "GET",
    ]);
    expect(onlyRecountButton(root)).toBe(button);
    expect(button.getAttribute("aria-disabled")).toBe("false");
    expect(alertOf(root)?.textContent).toBe(
      `Não foi possível contar ${NAMES}. ${PROBLEM_TEXT.session}`
    );
    expect(document.activeElement).toBe(alertOf(root));
    expect(queue).toHaveLength(0);
  });
});
