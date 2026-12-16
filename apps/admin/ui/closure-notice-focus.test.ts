import { describe, expect, it } from "vitest";
import { buttons, byId, type FakeElement, visibleText } from "./test-dom";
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
 * The focus of "Aviso de encerramento" never falls to the page: "Voltar" returns to the button that opened the step,
 * and the sentence of an act whose case could not be read again is shown with the focus on it.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const MAY_ACT = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "organization:purge",
  ],
};
const REASON = "owner_account_deleted";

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

const firstButton = (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  return target;
};

const click = async (root: FakeElement, text: string) => {
  firstButton(root, text).click();
  await flush();
};

const unreadable = () => json({ error: "failed", message: "x" }, 500);

describe("Voltar leaves the focus where the step was opened", () => {
  it("returns to Dispensar o aviso from the reasons, and sends nothing", async () => {
    const page = await openCase([closedStore()]);
    await click(page.root, "Dispensar o aviso");
    await click(page.root, "Voltar");
    expect(page.document.activeElement).toBe(
      firstButton(page.root, "Dispensar o aviso")
    );
    expect(posts(page.calls)).toHaveLength(0);
  });

  it("returns to Dispensar o aviso from the reasons after a review was left", async () => {
    const page = await openCase([closedStore()]);
    await click(page.root, "Dispensar o aviso");
    const radio = byId(page.root, `aviso-encerramento-motivo-${REASON}`);
    radio.checked = true;
    radio.dispatch("change");
    await click(page.root, "Revisar a dispensa");
    await click(page.root, "Voltar");
    await click(page.root, "Voltar");
    expect(page.document.activeElement).toBe(
      firstButton(page.root, "Dispensar o aviso")
    );
    expect(posts(page.calls)).toHaveLength(0);
  });

  it("returns to Reemitir o aviso from the review of the reissue, and sends nothing", async () => {
    const page = await openCase([closedStore()]);
    await click(page.root, "Reemitir o aviso");
    await click(page.root, "Voltar");
    expect(page.document.activeElement).toBe(
      firstButton(page.root, "Reemitir o aviso")
    );
    expect(posts(page.calls)).toHaveLength(0);
  });
});

describe("An act that ended and a case that could not be read again", () => {
  const sentence = "Não deu para mostrar o atendimento de novo";

  it("says the success with the focus on it, and offers Reler o atendimento", async () => {
    const page = await openCase([
      closedStore(),
      json({ dismissed: false, noticeId: "n-1", reissue: 1 }),
      unreadable(),
    ]);
    await click(page.root, "Reemitir o aviso");
    await click(page.root, "Confirmar reemissão do aviso");
    const text = visibleText(page.root);
    expect(text).toContain("Aviso reemitido.");
    expect(text).toContain(sentence);
    const focused = page.document.activeElement as FakeElement | null;
    expect(focused?.textContent).toContain("Aviso reemitido.");
    expect(focused?.textContent).toContain(sentence);
    expect(
      firstButton(page.root, "Reler o atendimento").hasAttribute("hidden")
    ).toBe(false);
  });

  it("says the refusal with the focus on it, and offers Reler o atendimento", async () => {
    const page = await openCase([
      closedStore(),
      json({ error: "closure_notice_delivered", message: "x" }, 409),
      unreadable(),
    ]);
    await click(page.root, "Reemitir o aviso");
    await click(page.root, "Confirmar reemissão do aviso");
    const focused = page.document.activeElement as FakeElement | null;
    expect(focused?.getAttribute("role")).toBe("alert");
    expect(focused?.textContent).toContain(sentence);
    expect(
      firstButton(page.root, "Reler o atendimento").hasAttribute("hidden")
    ).toBe(false);
  });
});
