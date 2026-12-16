import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byId,
  byTag,
  type FakeElement,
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
 * Where the focus goes when the Apagamento tab or the closure notice reads the case again without a result to say:
 * the title of the screen after a good read, the alert after a failed one. When a command ended and the read after it
 * failed, the sentence of the outcome is shown and focused with "Reler o atendimento" still on the screen.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const TITLE = "privacidade-caso-titulo";
const MAY = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "organization:purge",
    "organization:legal_hold",
  ],
};
const UNAVAILABLE = () => json({ error: "unavailable" }, 503);
const NOT_SHOWN =
  "Não deu para mostrar o atendimento de novo: use Reler o atendimento.";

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

const store = (status: string) =>
  json(diagnostics({ id: STORE, name: "Loja da Ana", status }));
const holds = () => json({ dueForReview: 0, holds: [], next: null });
const readAgain = (status = "closed") => [
  json(detail()),
  store(status),
  holds(),
];

const open = (answers: Answer[], action?: "purge") =>
  mount(
    [json(detail()), ...answers],
    json(MAY),
    () => NOW,
    screenContext({
      ...(action === undefined ? {} : { action }),
      id: CASE,
      screen: "privacidade-caso",
    })
  );

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.click();
  await flush();
};

const posts = (calls: Call[]) =>
  calls.filter((call) => call.init.method === "POST");

const titleOf = (root: FakeElement) => byId(root, TITLE);

const lineWith = (root: FakeElement, role: string, text: string) => {
  const line = allElements(root).find(
    (element) =>
      element.getAttribute("role") === role &&
      !element.hasAttribute("hidden") &&
      element.textContent.includes(text)
  );
  if (line === undefined) {
    throw new Error(`no ${role} line with ${text}`);
  }
  return line;
};

const toScheduleReview = async (root: FakeElement) => {
  await click(root, "Agendar o apagamento");
  byId(root, "purge-nome").value = "Loja da Ana";
  byId(root, "purge-nome").dispatch("input");
  const confirm = byTag(root, "button").find((button) =>
    button.textContent.startsWith("Agendar o apagamento da ")
  );
  if (confirm === undefined) {
    throw new Error("no confirm button");
  }
  return confirm;
};

describe("Apagamento: Voltar e Reler o atendimento", () => {
  it("Voltar from the review of scheduling leaves the focus on the title, with one read of the case", async () => {
    const mounted = await open([store("closed"), holds()], "purge");
    await toScheduleReview(mounted.root);
    mounted.queue.push(...readAgain());
    const before = mounted.calls.length;

    await click(mounted.root, "Voltar");

    expect(mounted.document.activeElement).toBe(titleOf(mounted.root));
    expect(mounted.calls.slice(before).map((call) => call.path)).toEqual([
      `/api/privacy-cases/${CASE}`,
      `/api/organizations/${STORE}/diagnostics`,
      "/api/legal-holds?limit=50",
    ]);
    expect(posts(mounted.calls)).toHaveLength(0);
  });

  it("Reler o atendimento after the store could not be read leaves the focus on the title", async () => {
    const mounted = await open([UNAVAILABLE()], "purge");
    mounted.queue.push(...readAgain());

    await click(mounted.root, "Reler o atendimento");

    expect(mounted.document.activeElement).toBe(titleOf(mounted.root));
    expect(buttons(mounted.root, "Reler o atendimento")).toHaveLength(0);
  });

  it("Reler o atendimento whose read fails leaves the focus on the alert", async () => {
    const mounted = await open([UNAVAILABLE()], "purge");
    mounted.queue.push(UNAVAILABLE());

    await click(mounted.root, "Reler o atendimento");

    const alert = allElements(mounted.root).find(
      (element) =>
        element.getAttribute("role") === "alert" &&
        !element.hasAttribute("hidden")
    );
    expect(alert).toBeDefined();
    expect(mounted.document.activeElement).toBe(alert);
  });
});

describe("Aviso de encerramento: Reler o atendimento", () => {
  it("leaves the focus on the title after a good read", async () => {
    const mounted = await open([UNAVAILABLE()]);
    mounted.queue.push(json(detail()), store("closed"));

    await click(mounted.root, "Reler o atendimento");

    expect(mounted.document.activeElement).toBe(titleOf(mounted.root));
    expect(buttons(mounted.root, "Reler o atendimento")).toHaveLength(0);
  });

  it("leaves the focus on the alert when the read fails", async () => {
    const mounted = await open([UNAVAILABLE()]);
    mounted.queue.push(UNAVAILABLE());

    await click(mounted.root, "Reler o atendimento");

    const alert = allElements(mounted.root).find(
      (element) =>
        element.getAttribute("role") === "alert" &&
        !element.hasAttribute("hidden")
    );
    expect(alert).toBeDefined();
    expect(mounted.document.activeElement).toBe(alert);
  });
});

describe("Apagamento: comando concluído e releitura que falha", () => {
  it("says the success with the focus on it and keeps Reler o atendimento", async () => {
    const mounted = await open(
      [
        store("closed"),
        holds(),
        json({
          changed: true,
          notBefore: "2026-11-12T15:00:00.000Z",
          status: "purge_pending",
        }),
        UNAVAILABLE(),
      ],
      "purge"
    );
    const confirm = await toScheduleReview(mounted.root);
    confirm.click();
    await flush();

    const line = lineWith(mounted.root, "status", NOT_SHOWN);
    expect(mounted.document.activeElement).toBe(line);
    expect(buttons(mounted.root, "Reler o atendimento")).toHaveLength(1);
    expect(posts(mounted.calls)).toHaveLength(1);
  });

  it("says the refusal with the focus on it and keeps Reler o atendimento", async () => {
    const mounted = await open(
      [
        store("closed"),
        holds(),
        json({ error: "closure_period_not_elapsed", message: "x" }, 409),
        UNAVAILABLE(),
      ],
      "purge"
    );
    const confirm = await toScheduleReview(mounted.root);
    confirm.click();
    await flush();

    const line = lineWith(mounted.root, "alert", NOT_SHOWN);
    expect(mounted.document.activeElement).toBe(line);
    expect(buttons(mounted.root, "Reler o atendimento")).toHaveLength(1);
    expect(posts(mounted.calls)).toHaveLength(1);
  });
});
