import { describe, expect, it } from "vitest";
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
const NOW = new Date("2026-11-05T15:00:00.000Z");
const CONFIRM = "Confirmar reemissão do aviso";
const REASON = "aviso-encerramento-motivo";

const MAY_ACT = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "organization:purge",
  ],
};

const detail = {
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
} as PrivacyCaseDetail;

const open = (answers: Answer[]) =>
  mount(
    [
      json(detail),
      json(diagnostics({ id: STORE, name: "Loja da Ana", status: "closed" })),
      ...answers,
    ],
    json(MAY_ACT),
    () => NOW,
    screenContext({ id: CASE, screen: "privacidade-caso" })
  );

const panelOf = (root: FakeElement) => {
  const found = allElements(root).find((element) =>
    (element.getAttribute("class") ?? "").startsWith("closure-notice ")
  );
  if (found === undefined) {
    throw new Error("no closure notice panel");
  }
  return found;
};

const buttonOf = (root: FakeElement, text: string): FakeElement => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  return target;
};

const click = async (root: FakeElement, text: string) => {
  const target = buttonOf(root, text);
  target.focus();
  target.click();
  await flush();
};

const posts = (calls: Call[]) =>
  calls.filter((call) => call.init.method === "POST");

const unanswered: Answer = () => new Promise<Response>(() => undefined);

describe("Aviso de encerramento, the review of an act", () => {
  it("starts from the heading of the reissue review", async () => {
    const { document, root } = await open([]);

    await click(root, "Reemitir o aviso");

    expect(document.activeElement?.textContent).toBe(
      "Revise antes de reemitir o aviso"
    );
  });

  it("starts from the heading of the dismissal review", async () => {
    const { document, root } = await open([]);
    await click(root, "Dispensar o aviso");
    const group = byId(root, REASON);
    const radio = allElements(group).find(
      (element) => element.getAttribute("type") === "radio"
    );
    if (radio === undefined) {
      throw new Error("no reason to choose");
    }
    radio.checked = true;
    radio.dispatch("change");

    await click(root, "Revisar a dispensa");

    expect(document.activeElement?.textContent).toBe(
      "Revise antes de dispensar o aviso"
    );
  });

  it("stays, with Voltar off, while the act is being sent", async () => {
    const { root } = await open([unanswered]);
    await click(root, "Reemitir o aviso");
    await click(root, CONFIRM);

    expect(buttonOf(root, "Voltar").getAttribute("aria-disabled")).toBe("true");
    await click(root, "Voltar");

    expect(visibleText(root)).toContain("Revise antes de reemitir o aviso");
    expect(buttons(root, "Reemitir o aviso")).toHaveLength(0);
  });

  it("can be sent again after too many requests", async () => {
    const limited = () => json({ error: "rate_limited" }, 429);
    const { calls, root } = await open([limited(), limited()]);
    await click(root, "Reemitir o aviso");

    await click(root, CONFIRM);

    expect(alertOf(panelOf(root))?.textContent).toBe(
      caseProblemText("rate_limited")
    );
    await click(root, CONFIRM);
    expect(posts(calls)).toHaveLength(2);
  });

  it("says a success as a success when the case cannot be read again", async () => {
    const { root } = await open([
      json({ dismissed: false, noticeId: "n-1", reissue: 1 }),
      json({ error: "unavailable" }, 503),
    ]);
    await click(root, "Reemitir o aviso");

    await click(root, CONFIRM);
    await flush();

    const panel = panelOf(root);
    expect(alertOf(panel)).toBeUndefined();
    expect(visibleText(panel)).toContain(
      "Aviso reemitido. Um aviso novo foi registrado para o dono atual. Não deu para mostrar o atendimento de novo: use Reler o atendimento."
    );
  });
});
