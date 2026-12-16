import { describe, expect, it } from "vitest";
import { CLOSURE_NOTICE_DISMISSALS } from "./privacy";
import {
  allElements,
  buttons,
  byId,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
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
 * "Voltar" in the review of a dismissal opens the choice again with the reason the operator marked and the focus on
 * it; "Dispensar o aviso" still opens it with nothing marked, so the screen never picks a reason for anyone.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const REASON = "aviso-encerramento-motivo";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const MAY_ACT = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "organization:purge",
  ],
};

const detail = () =>
  ({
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
      scopeCategories: ["customers"],
      stage: "decided",
      subjectReference: null,
    },
  }) as PrivacyCaseDetail;

const closedStore = () =>
  json(diagnostics({ id: STORE, name: "Loja da Ana", status: "closed" }));

const openCase = (answers: Parameters<typeof mount>[0]) =>
  mount(
    [json(detail()), ...answers],
    json(MAY_ACT),
    () => NOW,
    screenContext({ id: CASE, screen: "privacidade-caso" })
  );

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

const choose = (root: FakeElement, code: string) => {
  const radio = byId(root, `${REASON}-${code}`);
  for (const other of byTag(root, "input")) {
    if (other.getAttribute("name") === REASON) {
      other.checked = false;
    }
  }
  radio.checked = true;
  radio.dispatch("change");
};

const checkedReasons = (root: FakeElement) =>
  byTag(root, "input")
    .filter(
      (input) => input.getAttribute("name") === REASON && input.checked === true
    )
    .map((input) => input.getAttribute("value"));

const hasChoice = (root: FakeElement) =>
  allElements(root).some((element) => element.getAttribute("id") === REASON);

describe("Voltar from the review of a dismissal", () => {
  it.each(CLOSURE_NOTICE_DISMISSALS)(
    "keeps only the reason %s marked, with the focus on it and no request",
    async (code) => {
      const page = await openCase([closedStore()]);
      await click(page.root, "Dispensar o aviso");
      choose(page.root, code);
      await click(page.root, "Revisar a dispensa");
      await click(page.root, "Voltar");
      expect(hasChoice(page.root)).toBe(true);
      expect(checkedReasons(page.root)).toEqual([code]);
      expect(page.document.activeElement).toBe(
        byId(page.root, `${REASON}-${code}`)
      );
      expect(posts(page.calls)).toHaveLength(0);
    }
  );

  it("shows the same reason in the next review, and sends only the one chosen after changing it", async () => {
    const [first, firstWords] = CLOSURE_NOTICE_DISMISSALS[0] ?? [];
    const [second, secondWords] = CLOSURE_NOTICE_DISMISSALS[1] ?? [];
    if (!(first && firstWords && second && secondWords)) {
      throw new Error("the dismissal reasons are fewer than two");
    }
    const page = await openCase([
      closedStore(),
      json({ dismissed: true, noticeId: "n-1", reissue: 1 }),
      json(detail()),
      closedStore(),
    ]);
    await click(page.root, "Dispensar o aviso");
    choose(page.root, first);
    await click(page.root, "Revisar a dispensa");
    await click(page.root, "Voltar");
    await click(page.root, "Revisar a dispensa");
    expect(visibleText(page.root)).toContain("Revise antes de dispensar");
    expect(visibleText(page.root)).toContain(firstWords);
    await click(page.root, "Voltar");
    choose(page.root, second);
    await click(page.root, "Revisar a dispensa");
    expect(visibleText(page.root)).toContain(secondWords);
    await click(page.root, "Confirmar dispensa do aviso");
    expect(posts(page.calls)).toHaveLength(1);
    expect(JSON.parse(String(posts(page.calls)[0]?.init.body))).toEqual({
      organizationId: STORE,
      reason: second,
    });
  });

  it("opens the choice with nothing marked from Dispensar o aviso, even after a review was left", async () => {
    const [code] = CLOSURE_NOTICE_DISMISSALS[0] ?? [];
    if (code === undefined) {
      throw new Error("no dismissal reason");
    }
    const page = await openCase([closedStore()]);
    await click(page.root, "Dispensar o aviso");
    choose(page.root, code);
    await click(page.root, "Revisar a dispensa");
    await click(page.root, "Voltar");
    expect(checkedReasons(page.root)).toEqual([code]);
    await click(page.root, "Voltar");
    expect(hasChoice(page.root)).toBe(false);
    await click(page.root, "Dispensar o aviso");
    expect(hasChoice(page.root)).toBe(true);
    expect(checkedReasons(page.root)).toEqual([]);
    expect(page.document.activeElement).toBe(
      byId(page.root, `${REASON}-${code}`)
    );
    expect(posts(page.calls)).toHaveLength(0);
  });
});
