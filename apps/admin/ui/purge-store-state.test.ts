import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HELD_WHILE_SCHEDULED,
  NEXT_PURGE_CYCLE,
  PURGE_DONE,
  READ_FAILED,
} from "./purge-words";
import { caseProblemText } from "./refusal";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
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
import type { PrivacyCaseDetail } from "./types";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const OTHER_STORE = "0199a0a0-0000-7000-8000-0000000000a2";
const NOW = new Date("2026-11-05T15:00:00.000Z");

const MAY = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "organization:purge",
    "organization:legal_hold",
  ],
};
const WITHOUT_HOLD = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "organization:purge",
  ],
};

function detail(
  privacy: Partial<PrivacyCaseDetail["privacy"]> = {}
): PrivacyCaseDetail {
  return {
    actions: [],
    audit: [],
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
      ...privacy,
    },
  } as PrivacyCaseDetail;
}

const store = (status: string, id = STORE) =>
  json(diagnostics({ id, name: "Loja da Ana", status }));
const holds = (next: string | null = null) =>
  json({ dueForReview: 0, holds: [], next });

const open = (answers: Answer[], who = MAY, first = detail()) =>
  mount(
    [json(first), ...answers],
    json(who),
    () => NOW,
    screenContext({ action: "purge", id: CASE, screen: "privacidade-caso" })
  );

/** Each page is asked only after the one before was answered. */
const settle = async (turns: number): Promise<void> => {
  if (turns > 0) {
    await flush();
    await settle(turns - 1);
  }
};

const posts = (calls: Call[]) =>
  calls.filter((call) => call.init.method === "POST");

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.click();
  await flush();
};

const said = (root: FakeElement) =>
  allElements(root)
    .filter((element) => element.getAttribute("role") === "status")
    .map((element) => element.textContent);

const toHoldConfirmation = async (root: FakeElement) => {
  await click(root, "Pôr trava legal");
  byId(root, "purge-trava-data").value = "2026-12-15";
  await click(root, "Revisar a trava legal");
};

describe("the purge tab, by the case and the store's answers", () => {
  // the review date of the hold is checked against the device's clock
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("offers the scheduling when the accepted deletion already had its actions recorded", async () => {
    const { root } = await open(
      [store("closed"), holds()],
      MAY,
      detail({ stage: "executed" })
    );

    expect(buttons(root, "Agendar o apagamento")).toHaveLength(1);
  });

  it("draws nothing from the diagnostics of another store", async () => {
    const { calls, root } = await open([store("closed", OTHER_STORE), holds()]);

    expect(visibleText(root)).toContain(READ_FAILED);
    expect(buttons(root, "Agendar o apagamento")).toHaveLength(0);
    expect(
      calls.filter((call) => call.path.startsWith("/api/legal-holds"))
    ).toHaveLength(0);
  });

  it("stops after 20 pages of holds and says it could not check them", async () => {
    const endless = Array.from({ length: 25 }, (_, index) =>
      holds(`cursor-${index}`)
    );
    const { calls, root } = await open([store("closed"), ...endless, holds()]);
    await settle(30);

    expect(
      calls.filter((call) => call.path.startsWith("/api/legal-holds"))
    ).toHaveLength(20);
    expect(visibleText(root)).toContain(READ_FAILED);
    expect(buttons(root, "Agendar o apagamento")).toHaveLength(0);
  });

  it("does not say a hold keeps the data to who may not read the holds", async () => {
    const { root } = await open([store("purge_pending")], WITHOUT_HOLD);

    expect(visibleText(root)).toContain(
      `Os dados serão apagados ${NEXT_PURGE_CYCLE}.`
    );
    expect(visibleText(root)).not.toContain(HELD_WHILE_SCHEDULED);
  });

  it("says the store was already erased when the scheduling answers so", async () => {
    const { root } = await open([
      store("closed"),
      holds(),
      json({ changed: true, status: "purged" }),
      json(detail()),
      store("purged"),
      holds(),
    ]);
    await click(root, "Agendar o apagamento");
    const typed = byId(root, "purge-nome");
    typed.value = "Loja da Ana";
    typed.dispatch("input");
    await click(root, "Agendar o apagamento da Loja da Ana (…0000a1)");
    await flush();

    expect(said(root)).toContain(PURGE_DONE);
    expect(visibleText(root)).not.toContain("Apagamento agendado.");
  });

  it("keeps the review on screen after too many requests, for another try", async () => {
    const limited = () => json({ error: "rate_limited" }, 429);
    const { calls, root } = await open([
      store("closed"),
      holds(),
      limited(),
      limited(),
    ]);
    await toHoldConfirmation(root);
    const before = calls.length;

    await click(root, "Confirmar a trava legal");

    expect(calls).toHaveLength(before + 1);
    expect(alertOf(root)?.textContent).toBe(caseProblemText("rate_limited"));
    expect(
      buttons(root, "Confirmar a trava legal")[0]?.getAttribute("aria-disabled")
    ).toBe("false");
    await click(root, "Confirmar a trava legal");
    expect(posts(calls)).toHaveLength(2);
  });

  it("warns that files already erased by the scheduled purge do not come back", async () => {
    const { root } = await open([
      store("closed"),
      holds(),
      json({
        changed: true,
        held: true,
        renewed: false,
        storageTouched: true,
      }),
      json(detail()),
      store("closed"),
      holds(),
    ]);
    await toHoldConfirmation(root);

    await click(root, "Confirmar a trava legal");
    await flush();

    expect(said(root)).toContain(
      "Trava legal posta. O apagamento agendado já tinha apagado arquivos do armazenamento: eles não voltam."
    );
  });
});
