import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { allElements, buttons, byId, type FakeElement } from "./test-dom";
import {
  type Answer,
  alertOf,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { PrivacyCaseDetail, SupportCaseDetail } from "./types";

/**
 * Where the focus goes when the operator rereads: a reread button leaves the page when it is used, so a successful
 * read lands on the line that says the result (the store's state, the grants, the title of the case), a failed one on
 * the alert, and a read that nobody asked for (opening the case, the read after a confirmed act) moves nothing. The
 * fake DOM never lets go of a focused element that left the page, so each test names the element that has the focus.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-10-28T15:07:00.000Z");

const ALL = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "organization:suspend",
    "organization:classify",
    "privacy_case:manage",
  ],
};

function supportDetail(
  overrides: Partial<SupportCaseDetail["case"]> = {}
): SupportCaseDetail {
  return {
    audit: [],
    case: {
      closedAt: null,
      context: null,
      id: CASE,
      kind: "support",
      openedAt: "2026-10-28T13:05:00.000Z",
      openedBy: OWNER.principal.id,
      organizationId: STORE,
      organizationName: "Loja da Ana",
      reason: "Dono pediu ajuda com o estoque",
      resolution: null,
      status: "open",
      ...overrides,
    },
    grants: [],
  };
}

function privacyDetail(stage: string): PrivacyCaseDetail {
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
      decision: null,
      decisionNote: null,
      decisionReason: null,
      dueAt: "2026-11-14T15:00:00.000Z",
      identityMethod: null,
      identityStatus: null,
      note: "Pedido pelo e-mail de suporte",
      overdue: false,
      polarisRole: null,
      receivedAt: "2026-10-30T15:00:00.000Z",
      requesterKind: "data_subject",
      requestType: "deletion",
      resolvedAt: null,
      scopeCategories: null,
      stage,
      subjectReference: null,
    },
  } as PrivacyCaseDetail;
}

const state = (status: string) => json(diagnostics({ id: STORE, status }));

const grantsReport = (grants: unknown[]) =>
  json({ ...diagnostics({ id: STORE }), grants });

const inForce = {
  expiresAt: "2026-11-02T15:00:00.000Z",
  flagValue: null,
  id: GRANT,
  key: "variants.active.max",
  limitValue: 2000,
  revokedAt: null,
  startsAt: "2026-10-28T12:00:00.000Z",
};

const failure = (error: string, status: number) =>
  new Response(JSON.stringify({ error }), {
    headers: { "content-type": "application/json" },
    status,
  });

const supportCase = (
  answers: Answer[],
  who: typeof OWNER = ALL,
  detail = supportDetail()
) =>
  mount(
    [json(detail), ...answers],
    json(who),
    () => NOW,
    screenContext({ id: CASE, screen: "caso" })
  );

const privacyCase = (answers: Answer[], stage = "requested") =>
  mount(
    [json(privacyDetail(stage)), ...answers],
    json(ALL),
    () => NOW,
    screenContext({ id: CASE, screen: "privacidade-caso" })
  );

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.click();
  await flush();
};

const statusLine = (root: FakeElement, start: string) => {
  const line = allElements(root).find(
    (element) =>
      element.getAttribute("role") === "status" &&
      element.textContent.startsWith(start)
  );
  if (line === undefined) {
    throw new Error(`no status line ${start}`);
  }
  return line;
};

describe("Reler a situação", () => {
  const failedFirst = () =>
    supportCase([failure("unavailable", 503), state("active")]);

  it("after a good read, the focus is on the line that says the state of the store", async () => {
    const mounted = await failedFirst();
    expect(mounted.document.activeElement).toBe(alertOf(mounted.root));

    await click(mounted.root, "Reler a situação");

    const line = statusLine(mounted.root, "Situação da loja: ");
    expect(line.textContent).toContain("Situação da loja: ");
    expect(mounted.document.activeElement).toBe(line);
    expect(buttons(mounted.root, "Suspender a loja")).toHaveLength(1);
  });

  it("after a failed read, the focus is on the alert", async () => {
    const mounted = await supportCase([
      failure("unavailable", 503),
      failure("unavailable", 503),
    ]);

    await click(mounted.root, "Reler a situação");

    const alert = alertOf(mounted.root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(mounted.document.activeElement).toBe(alert);
  });

  it("opening the case reads the state without moving the focus", async () => {
    const mounted = await supportCase([state("active")]);

    expect(buttons(mounted.root, "Suspender a loja")).toHaveLength(1);
    expect(mounted.document.activeElement).toBeNull();
  });

  it.each([
    [
      "suspending",
      "active",
      "Suspender a loja",
      "Confirmar suspensão da loja",
      { changed: true, revokedLeases: 0, status: "suspended" },
      "suspended",
      "Loja suspensa às ",
    ],
    [
      "reactivating",
      "suspended",
      "Reativar a loja",
      "Confirmar reativação da loja",
      { changed: true, status: "active" },
      "active",
      "Loja reativada às ",
    ],
  ])(
    "after %s, the focus stays on the line of the result of the act",
    async (_name, before, open, confirm, answer, after, said) => {
      const mounted = await supportCase([
        state(before),
        json(answer),
        state(after),
      ]);

      await click(mounted.root, open);
      await click(mounted.root, confirm);

      const line = statusLine(mounted.root, said);
      expect(mounted.document.activeElement).toBe(line);
    }
  );
});

describe("Reler as liberações temporárias", () => {
  const endUnknown = async (reread: Answer) => {
    const mounted = await supportCase(
      [grantsReport([inForce]), failure("unavailable", 503), reread],
      OWNER
    );
    await click(mounted.root, "Ver liberações temporárias em vigor");
    await click(mounted.root, "Encerrar liberação temporária");
    await click(mounted.root, "Confirmar encerramento da liberação temporária");
    return mounted;
  };

  it("after a good read, the focus is on the line that says when the grants were read", async () => {
    const mounted = await endUnknown(grantsReport([]));
    expect(mounted.document.activeElement).toBe(alertOf(mounted.root));

    await click(mounted.root, "Reler as liberações temporárias");

    const line = statusLine(mounted.root, "Liberações temporárias lidas às ");
    expect(mounted.document.activeElement).toBe(line);
  });

  it("after a failed read, the focus is on the alert", async () => {
    const mounted = await endUnknown(failure("unavailable", 503));

    await click(mounted.root, "Reler as liberações temporárias");

    const active = mounted.document.activeElement;
    expect(active?.getAttribute("role")).toBe("alert");
    expect(active?.textContent).toBe(PROBLEM_TEXT.unavailable);
  });

  it("Atualizar liberações temporárias keeps the focus on its own button", async () => {
    const mounted = await supportCase(
      [grantsReport([inForce]), grantsReport([])],
      OWNER
    );
    await click(mounted.root, "Ver liberações temporárias em vigor");
    const [button] = buttons(mounted.root, "Atualizar liberações temporárias");
    button?.focus();

    await click(mounted.root, "Atualizar liberações temporárias");

    expect(mounted.document.activeElement).toBe(button);
  });

  it("after ending a grant, the focus stays on the line of the result of the act", async () => {
    const mounted = await supportCase(
      [
        grantsReport([inForce]),
        json({ outcomeRecorded: true, revoked: true }),
        grantsReport([]),
      ],
      OWNER
    );
    await click(mounted.root, "Ver liberações temporárias em vigor");
    await click(mounted.root, "Encerrar liberação temporária");
    await click(mounted.root, "Confirmar encerramento da liberação temporária");

    const line = statusLine(mounted.root, "Liberação temporária encerrada às ");
    expect(mounted.document.activeElement).toBe(line);
  });

  it("after giving a grant, the focus stays on the line of the result of the act", async () => {
    const mounted = await supportCase(
      [
        json({
          created: true,
          id: GRANT,
          organizationId: STORE,
          outcomeRecorded: true,
        }),
        grantsReport([inForce]),
      ],
      OWNER
    );
    await click(mounted.root, "Dar uma liberação temporária");
    const key = byId(mounted.root, "concessao-chave");
    key.value = "variants.active.max";
    key.dispatch("change");
    byId(mounted.root, "concessao-valor").value = "2000";
    byId(mounted.root, "concessao-horas").value = "48";
    byId(mounted.root, "concessao-motivo").value = "Compensação pela queda";
    await click(mounted.root, "Revisar a liberação temporária");
    await click(mounted.root, "Confirmar liberação temporária");

    const line = statusLine(mounted.root, "Liberação temporária dada às ");
    expect(mounted.document.activeElement).toBe(line);
  });
});

describe("Recarregar o atendimento", () => {
  const closeUnknown = async (reload: Answer) => {
    const mounted = await supportCase([
      state("active"),
      new Error("offline"),
      reload,
    ]);
    await click(mounted.root, "Fechar atendimento");
    await click(mounted.root, "Revisar o fechamento");
    await click(mounted.root, "Confirmar o fechamento do atendimento");
    return mounted;
  };

  it("after a good read of the support case, the focus is on the title", async () => {
    const mounted = await closeUnknown(
      json(supportDetail({ closedAt: NOW.toISOString(), status: "closed" }))
    );
    expect(mounted.document.activeElement).toBe(alertOf(mounted.root));

    await click(mounted.root, "Recarregar o atendimento");

    const title = byId(mounted.root, "caso-titulo");
    expect(title.tagName).toBe("h2");
    expect(title.getAttribute("tabindex")).toBe("-1");
    expect(mounted.document.activeElement).toBe(title);
  });

  it("after a failed read of the support case, the focus is on the alert", async () => {
    const mounted = await closeUnknown(failure("unavailable", 503));

    await click(mounted.root, "Recarregar o atendimento");

    const alert = alertOf(mounted.root);
    expect(alert).toBeDefined();
    expect(mounted.document.activeElement).toBe(alert);
  });

  it("opening the support case moves no focus", async () => {
    const mounted = await supportCase([state("active")]);

    expect(mounted.document.activeElement).toBeNull();
  });

  it("after a good read of the privacy case, the focus is on the title", async () => {
    const mounted = await privacyCase([
      new Error("offline"),
      json(privacyDetail("identity_checked")),
    ]);
    byId(mounted.root, "etapa-identity-status").value = "verified";
    byId(mounted.root, "etapa-identity-status").dispatch("change");
    byId(mounted.root, "etapa-identity-metodo").value = "email_ownership";
    byId(mounted.root, "etapa-identity-metodo").dispatch("change");
    await click(mounted.root, "Revisar identidade");
    await click(mounted.root, "Registrar identidade");
    expect(mounted.document.activeElement).toBe(alertOf(mounted.root));

    await click(mounted.root, "Recarregar o atendimento");

    const title = byId(mounted.root, "privacidade-caso-titulo");
    expect(title.tagName).toBe("h2");
    expect(title.getAttribute("tabindex")).toBe("-1");
    expect(mounted.document.activeElement).toBe(title);
  });

  it("after a failed read of the privacy case, the focus is on the alert", async () => {
    const mounted = await privacyCase([
      new Error("offline"),
      failure("unavailable", 503),
    ]);
    byId(mounted.root, "etapa-identity-status").value = "verified";
    byId(mounted.root, "etapa-identity-status").dispatch("change");
    byId(mounted.root, "etapa-identity-metodo").value = "email_ownership";
    byId(mounted.root, "etapa-identity-metodo").dispatch("change");
    await click(mounted.root, "Revisar identidade");
    await click(mounted.root, "Registrar identidade");

    await click(mounted.root, "Recarregar o atendimento");

    const alert = alertOf(mounted.root);
    expect(alert).toBeDefined();
    expect(mounted.document.activeElement).toBe(alert);
  });

  it("opening the privacy case moves no focus", async () => {
    const mounted = await privacyCase([]);

    expect(mounted.document.activeElement).toBeNull();
  });
});
