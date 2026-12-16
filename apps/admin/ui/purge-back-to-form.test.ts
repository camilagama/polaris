import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  type Call,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { PrivacyCaseDetail } from "./types";

/**
 * "Voltar" on the review of cancelling the schedule and on the review of placing or changing the hold: it opens the
 * form of that act again with what was typed, the focus on the field and no request. The review of scheduling and the
 * one of releasing still read the case again.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const CONTEXT = screenContext({
  action: "purge",
  id: CASE,
  screen: "privacidade-caso",
});
const MAY = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "organization:purge",
    "organization:legal_hold",
  ],
};
const REASON = "purge-cancelar-motivo";
const DAY = "purge-trava-data";

const detail = () =>
  ({
    actions: [],
    audit: [
      {
        at: "2026-11-04T15:00:00.000Z",
        detail: null,
        entityType: null,
        eventType: "organization.purge_scheduled",
        principalId: OWNER.principal.id,
      },
    ],
    case: {
      closedAt: null,
      id: CASE,
      openedAt: "2026-10-30T15:00:00.000Z",
      organizationId: STORE,
      organizationName: "Loja da Ana",
      resolution: null,
      status: "open",
    },
    privacy: {
      channel: "email",
      decision: "accept",
      decisionNote: null,
      decisionReason: null,
      dueAt: "2026-11-14T15:00:00.000Z",
      identityMethod: "email_ownership",
      identityStatus: "verified",
      note: null,
      overdue: false,
      polarisRole: "controller",
      receivedAt: "2026-10-30T15:00:00.000Z",
      requesterKind: "organization_owner",
      requestType: "deletion",
      resolvedAt: null,
      scopeCategories: [
        "organization_profile",
        "customers",
        "sales",
        "inventory_catalog",
        "media",
      ],
      stage: "decided",
      subjectReference: null,
    },
  }) as PrivacyCaseDetail;

const hold = () => ({
  id: "0199a0a0-0000-7000-8000-0000000000b1",
  organizationId: STORE,
  placedAt: "2026-10-31T15:00:00.000Z",
  placedBy: OWNER.principal.id,
  reviewAt: "2026-12-15T15:00:00.000Z",
  reviewDue: false,
  supportCaseId: CASE,
});
const page = (held = false) =>
  json({ dueForReview: 0, holds: held ? [hold()] : [], next: null });
const store = (status: string) =>
  json(diagnostics({ id: STORE, name: "Loja da Ana", status }));

const open = (status: string, held = false, more: Answer[] = []) =>
  mount(
    [json(detail()), store(status), page(held), ...more],
    json(MAY),
    () => NOW,
    CONTEXT
  );

const posts = (calls: Call[]) =>
  calls.filter((call) => call.init.method === "POST");
const bodyOf = (call: Call | undefined) =>
  JSON.parse(String(call?.init.body ?? "null"));

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.click();
  await flush();
};

const type = (root: FakeElement, id: string, value: string) => {
  const input = byId(root, id);
  input.value = value;
  input.dispatch("input");
  return input;
};

const counterOf = (root: FakeElement, id: string) =>
  byId(root, `${id}-contador`).textContent;

const hasButton = (root: FakeElement, text: string) =>
  buttons(root, text).length > 0;

const reviewHeading = (root: FakeElement) =>
  allElements(root).find(
    (element) => element.getAttribute("id") === "purge-revisao"
  );

describe("Voltar on the review of cancelling the schedule", () => {
  const toReview = async (reason: string) => {
    const mounted = await open("purge_pending");
    await click(mounted.root, "Cancelar o agendamento");
    type(mounted.root, REASON, reason);
    await click(mounted.root, "Revisar o cancelamento");
    return mounted;
  };

  it("opens the form with the reason, its count and the focus on the field, with no request", async () => {
    const mounted = await toReview("  pedido do dono da loja  ");
    const before = mounted.calls.length;
    await click(mounted.root, "Voltar");
    const field = byId(mounted.root, REASON);
    expect(field.value).toBe("pedido do dono da loja");
    expect(counterOf(mounted.root, REASON)).toBe("22 de 500 caracteres");
    expect(mounted.document.activeElement).toBe(field);
    expect(mounted.calls).toHaveLength(before);
  });

  it("counts a reason of 500 emoji as 500 characters", async () => {
    const mounted = await toReview("😀".repeat(500));
    await click(mounted.root, "Voltar");
    expect(counterOf(mounted.root, REASON)).toBe("500 de 500 caracteres");
  });

  it("reviews and sends only the corrected reason, in one request", async () => {
    const mounted = await open("purge_pending", false, [
      json({ changed: true, status: "closed" }),
      json(detail()),
      store("closed"),
      page(),
    ]);
    await click(mounted.root, "Cancelar o agendamento");
    type(mounted.root, REASON, "motivo errado");
    await click(mounted.root, "Revisar o cancelamento");
    await click(mounted.root, "Voltar");
    type(mounted.root, REASON, "motivo certo");
    expect(counterOf(mounted.root, REASON)).toBe("12 de 500 caracteres");
    await click(mounted.root, "Revisar o cancelamento");
    const text = visibleText(mounted.root);
    expect(text).toContain("motivo certo");
    expect(text).not.toContain("motivo errado");
    await click(mounted.root, "Confirmar o cancelamento do agendamento");
    const sent = posts(mounted.calls);
    expect(sent).toHaveLength(1);
    expect(bodyOf(sent[0])).toEqual({
      organizationId: STORE,
      reason: "motivo certo",
    });
  });

  it("does nothing while the request is in flight", async () => {
    let release: (answer: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const mounted = await open("purge_pending", false, [() => pending]);
    await click(mounted.root, "Cancelar o agendamento");
    type(mounted.root, REASON, "pedido do dono");
    await click(mounted.root, "Revisar o cancelamento");
    await click(mounted.root, "Confirmar o cancelamento do agendamento");
    const before = mounted.calls.length;
    await click(mounted.root, "Voltar");
    expect(hasButton(mounted.root, "Revisar o cancelamento")).toBe(false);
    expect(reviewHeading(mounted.root)).toBeDefined();
    expect(mounted.calls).toHaveLength(before);
    release(json({ error: "unavailable" }, 503));
    await flush();
  });
});

describe.each([
  ["placing the hold", false, "Pôr trava legal", "Revisar a trava legal"],
  ["changing the date", true, "Mudar a data de revisão", "Revisar a nova data"],
])("Voltar on the review of %s", (_name, held, openText, reviewText) => {
  const confirmText = held
    ? "Confirmar a nova data de revisão"
    : "Confirmar a trava legal";
  const toReview = async (day: string, more: Answer[] = []) => {
    const mounted = await open("closed", held, more);
    await click(mounted.root, openText);
    type(mounted.root, DAY, day);
    await click(mounted.root, reviewText);
    return mounted;
  };

  it("opens the form with the date and the focus on the field, with no request", async () => {
    const mounted = await toReview("2026-12-01");
    const before = mounted.calls.length;
    await click(mounted.root, "Voltar");
    const field = byId(mounted.root, DAY);
    expect(field.value).toBe("2026-12-01");
    expect(mounted.document.activeElement).toBe(field);
    expect(hasButton(mounted.root, reviewText)).toBe(true);
    expect(mounted.calls).toHaveLength(before);
  });

  it("reviews and sends only the corrected date, in one request", async () => {
    const mounted = await toReview("2026-12-01", [
      json({ changed: true, held: true }),
      json(detail()),
      store("closed"),
      page(true),
    ]);
    await click(mounted.root, "Voltar");
    type(mounted.root, DAY, "2026-12-02");
    await click(mounted.root, reviewText);
    const text = visibleText(mounted.root);
    expect(text).toContain("02/12/2026");
    expect(text).not.toContain("01/12/2026");
    await click(mounted.root, confirmText);
    const sent = posts(mounted.calls);
    expect(sent).toHaveLength(1);
    expect(bodyOf(sent[0])).toEqual({
      organizationId: STORE,
      reviewAt: "2026-12-02T23:59:59-03:00",
    });
  });

  it("does nothing while the request is in flight", async () => {
    let release: (answer: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const mounted = await toReview("2026-12-01", [() => pending]);
    await click(mounted.root, confirmText);
    const before = mounted.calls.length;
    await click(mounted.root, "Voltar");
    expect(hasButton(mounted.root, reviewText)).toBe(false);
    expect(reviewHeading(mounted.root)).toBeDefined();
    expect(mounted.calls).toHaveLength(before);
    release(json({ error: "unavailable" }, 503));
    await flush();
  });
});

describe("Voltar on the reviews that keep reading the case", () => {
  it("rereads the case from the review of releasing the hold", async () => {
    const mounted = await open("closed", true, [
      json(detail()),
      store("closed"),
      page(true),
    ]);
    await click(mounted.root, "Liberar trava legal");
    const before = mounted.calls.length;
    await click(mounted.root, "Voltar");
    expect(mounted.calls.length).toBeGreaterThan(before);
  });
});
