import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allElements, buttons, byId, type FakeElement } from "./test-dom";
import {
  type Answer,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";
import type {
  PrivacyCaseDetail,
  RefundWindowView,
  SupportCaseDetail,
  SupportCaseSummary,
} from "./types";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");

const who = (...capabilities: string[]) =>
  json({ ...OWNER, capabilities: [...OWNER.capabilities, ...capabilities] });

const click = async (root: FakeElement, text: string, index = 0) => {
  const found = buttons(root, text)[index];
  if (found === undefined) {
    throw new Error(`no button "${text}" at ${index}`);
  }
  found.click();
  await flush();
};

const dangerous = (root: FakeElement) =>
  allElements(root)
    .filter((element) => element.getAttribute("class") === "destructive")
    .map((element) => element.textContent);

const expectInk = (root: FakeElement, confirm: string) => {
  const found = buttons(root, confirm).at(-1);
  expect(found?.textContent).toBe(confirm);
  expect(found?.getAttribute("class")).toBeNull();
  expect(dangerous(root)).toEqual([]);
};

const supportCase: SupportCaseSummary = {
  closedAt: null,
  id: CASE,
  kind: "support",
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId: STORE,
  organizationName: "Loja do Bruno",
  reason: "Dono pediu reembolso por e-mail",
  status: "open",
};

const billing: RefundWindowView = {
  currentChargeAmount: "249.00",
  firstChargeAmount: "249.00",
  firstChargeAt: "2026-10-24T18:30:00.000Z",
  method: "card",
  now: "2026-10-28T15:07:12.000Z",
  refundable: true,
  refundRequestedAt: null,
  refundsHere: true,
  renewal: {
    accessUntil: null,
    renewsOn: "2026-11-24",
    resubscribeFrom: null,
    status: "renewing",
  },
  request: null,
  state: "active",
  window: { open: true, until: "2026-11-02T02:59:59.000Z" },
};

async function readBilling(answers: Answer[] = []) {
  const page = await mount(
    [
      json({
        next: null,
        organizations: [summary({ id: STORE, name: "Loja do Bruno" })],
      }),
      json({ error: "unavailable" }, 503),
      json({ cases: [supportCase], next: null }),
      json(billing),
      ...answers,
    ],
    who("billing:refund")
  );
  await page.search("Loja");
  await click(page.root, "Ver loja");
  await click(page.root, "Ver atendimentos abertos desta loja");
  await click(page.root, "Ler a cobrança");
  return page;
}

const typeReason = (root: FakeElement) => {
  const field = byId(root, "cobranca-motivo");
  field.value = "O dono pediu por e-mail";
  field.dispatch("input");
};

const supportDetail: SupportCaseDetail = {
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
    reason: "Dono pediu ajuda",
    resolution: null,
    status: "open",
  },
  grants: [],
};

const openSupportCase = (answers: Answer[], operator: Answer = who()) =>
  mount(
    [json(supportDetail), ...answers],
    operator,
    undefined,
    screenContext({ id: CASE, screen: "caso" })
  );

function privacyDetail(
  stage: string,
  privacy: Partial<PrivacyCaseDetail["privacy"]> = {},
  audit: PrivacyCaseDetail["audit"] = []
): PrivacyCaseDetail {
  return {
    actions: [],
    audit,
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
      stage,
      subjectReference: null,
      ...privacy,
    },
  } as PrivacyCaseDetail;
}

const hold = {
  id: "0199a0a0-0000-7000-8000-0000000000b1",
  organizationId: STORE,
  placedAt: "2026-10-31T15:00:00.000Z",
  placedBy: OWNER.principal.id,
  reviewAt: "2026-12-15T15:00:00.000Z",
  reviewDue: false,
  supportCaseId: CASE,
};

const openPurge = (status: string, holds: (typeof hold)[] = []) =>
  mount(
    [
      json(privacyDetail("decided")),
      json(diagnostics({ id: STORE, name: "Loja da Ana", status })),
      json({ dueForReview: 0, holds, next: null }),
    ],
    who("privacy_case:manage", "organization:purge", "organization:legal_hold"),
    () => NOW,
    screenContext({ action: "purge", id: CASE, screen: "privacidade-caso" })
  );

const openNotice = () =>
  mount(
    [
      json(privacyDetail("decided", { scopeCategories: ["customers"] })),
      json(diagnostics({ id: STORE, name: "Loja da Ana", status: "closed" })),
    ],
    who("privacy_case:manage", "organization:purge"),
    () => NOW,
    screenContext({ id: CASE, screen: "privacidade-caso" })
  );

describe("cancelling the renewal and refunding", () => {
  const CANCEL = "Confirmar o cancelamento da renovação";
  const REFUND = "Reembolsar R$ 249,00";
  const RETRY = "Tentar de novo (mesmo pedido)";
  const unsure = () =>
    Promise.resolve(json({ error: "provider_unavailable" }, 502));

  it("has the danger colour on the cancellation's confirmation only, not on the openers nor on Voltar", async () => {
    const { root } = await readBilling();
    expect(dangerous(root)).toEqual([]);

    await click(root, "Cancelar a renovação");

    expect(dangerous(root)).toEqual([CANCEL]);
    expect(buttons(root, "Voltar")[0]?.getAttribute("class")).toBe("secondary");
  });

  it("has the danger colour on the refund's confirmation only, not on its opener", async () => {
    const { root } = await readBilling();

    await click(root, REFUND);

    expect(dangerous(root)).toEqual([REFUND]);
    expect(buttons(root, REFUND)[0]?.getAttribute("class")).toBe("secondary");
    expect(buttons(root, "Voltar")[0]?.getAttribute("class")).toBe("secondary");
  });

  it.each([
    ["the cancellation", "Cancelar a renovação", CANCEL, 0],
    ["the refund", REFUND, REFUND, 1],
  ])(
    "keeps it on %s when the button becomes the same request again, and not on the re-read",
    async (_, opener, confirm, index) => {
      const { root } = await readBilling([unsure]);
      await click(root, opener);
      typeReason(root);

      await click(root, confirm, index);

      expect(dangerous(root)).toEqual([RETRY]);
    }
  );
});

describe("ending a temporary entitlement", () => {
  const report = () =>
    json({
      ...diagnostics({ id: STORE }),
      grants: [
        {
          expiresAt: "2026-11-02T15:00:00.000Z",
          flagValue: null,
          id: GRANT,
          key: "variants.active.max",
          limitValue: 2000,
          revokedAt: null,
          startsAt: "2026-10-28T12:00:00.000Z",
        },
      ],
    });

  it("has the danger colour on the confirmation only, not on the opener nor on Voltar", async () => {
    const { root } = await openSupportCase([report()]);
    await click(root, "Ver liberações temporárias em vigor");
    expect(dangerous(root)).toEqual([]);

    await click(root, "Encerrar liberação temporária");

    expect(dangerous(root)).toEqual([
      "Confirmar encerramento da liberação temporária",
    ]);
    expect(buttons(root, "Voltar")[0]?.getAttribute("class")).toBe("secondary");
  });

  it("leaves giving one, which takes nothing from the store, in ink", async () => {
    const { root } = await openSupportCase([]);
    await click(root, "Dar uma liberação temporária");
    const key = byId(root, "concessao-chave");
    key.value = "variants.active.max";
    key.dispatch("change");
    byId(root, "concessao-valor").value = "2000";
    byId(root, "concessao-horas").value = "48";
    byId(root, "concessao-motivo").value = "Compensação pela queda";

    await click(root, "Revisar a liberação temporária");

    expectInk(root, "Confirmar liberação temporária");
  });
});

describe("the temporary access to the customers", () => {
  const operator = () => who("tenant_access:grant", "tenant_data:read");

  it("leaves giving it in ink", async () => {
    const { root } = await openSupportCase([], operator());
    await click(root, "Dar acesso aos clientes");
    byId(root, "acesso-minutos").value = "60";

    await click(root, "Revisar o acesso");

    expectInk(root, "Confirmar acesso");
  });

  it("leaves ending it in ink", async () => {
    const { root } = await mount(
      [
        json({
          ...supportDetail,
          grants: [
            {
              active: true,
              expiresAt: "2026-10-28T18:45:00.000Z",
              id: GRANT,
              principalId: OWNER.principal.id,
              revokedAt: null,
              startsAt: "2026-10-28T14:00:00.000Z",
            },
          ],
        }),
      ],
      operator(),
      undefined,
      screenContext({ id: CASE, screen: "caso" })
    );

    await click(root, "Encerrar acesso agora");

    expectInk(root, "Confirmar encerramento do acesso");
  });
});

describe("the closure notice", () => {
  it("has the danger colour on the dismissal's confirmation only, not on the steps before it", async () => {
    const { root } = await openNotice();
    await click(root, "Dispensar o aviso");
    const reason = byId(
      root,
      "aviso-encerramento-motivo-owner_account_deleted"
    );
    reason.checked = true;
    reason.dispatch("change");
    expect(dangerous(root)).toEqual([]);

    await click(root, "Revisar a dispensa");

    expect(dangerous(root)).toEqual(["Confirmar dispensa do aviso"]);
    expect(buttons(root, "Voltar")[0]?.getAttribute("class")).toBe("secondary");
  });

  it("leaves the reissue, which sends again, in ink", async () => {
    const { root } = await openNotice();

    await click(root, "Reemitir o aviso");

    expectInk(root, "Confirmar reemissão do aviso");
  });
});

describe("the purge and the legal hold", () => {
  // the hold form bounds the review date by the browser's clock, not by the one given to the page
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("has the danger colour on the scheduling's confirmation only, before and after the name is typed", async () => {
    const { root } = await openPurge("closed");
    expect(dangerous(root)).toEqual([]);

    await click(root, "Agendar o apagamento");

    const confirm = `Agendar o apagamento da Loja da Ana (…${STORE.slice(-6)})`;
    expect(dangerous(root)).toEqual([confirm]);
    expect(buttons(root, "Voltar")[0]?.getAttribute("class")).toBe("secondary");
    expect(buttons(root, "Reler o atendimento")[0]?.getAttribute("class")).toBe(
      "secondary"
    );
    const name = byId(root, "purge-nome");
    name.value = "Loja da Ana";
    name.dispatch("input");
    expect(dangerous(root)).toEqual([confirm]);
  });

  it("leaves cancelling the schedule in ink", async () => {
    const { root } = await openPurge("purge_pending");
    await click(root, "Cancelar o agendamento");
    byId(root, "purge-cancelar-motivo").value = "pedido do dono";

    await click(root, "Revisar o cancelamento");

    expectInk(root, "Confirmar o cancelamento do agendamento");
  });

  it.each([
    ["placing", [], "Pôr trava legal", "Confirmar a trava legal"],
    [
      "renewing",
      [hold],
      "Mudar a data de revisão",
      "Confirmar a nova data de revisão",
    ],
  ])("leaves %s the hold in ink", async (_, holds, opener, confirm) => {
    const { root } = await openPurge("closed", holds);
    await click(root, opener);
    byId(root, "purge-trava-data").value = "2026-12-01";

    await click(
      root,
      opener === "Pôr trava legal"
        ? "Revisar a trava legal"
        : "Revisar a nova data"
    );

    expectInk(root, confirm);
  });

  it("leaves releasing the hold in ink", async () => {
    const { root } = await openPurge("closed", [hold]);

    await click(root, "Liberar trava legal");

    expectInk(root, "Liberar trava legal");
  });
});

const choose = (root: FakeElement, id: string, value: string) => {
  const field = byId(root, id);
  field.value = value;
  field.dispatch("change");
};

type Step = [
  stage: string,
  review: string,
  confirm: string,
  fill: (root: FakeElement) => void,
];

const STEPS: Step[] = [
  [
    "requested",
    "Revisar identidade",
    "Registrar identidade",
    (root) => {
      choose(root, "etapa-identity-status", "verified");
      choose(root, "etapa-identity-metodo", "email_ownership");
    },
  ],
  [
    "identity_checked",
    "Revisar papel do Polaris",
    "Registrar papel do Polaris",
    (root) => choose(root, "etapa-role-papel", "processor"),
  ],
  [
    "role_determined",
    "Revisar escopo",
    "Registrar escopo",
    (root) => {
      byId(root, "etapa-scope-customers").checked = true;
    },
  ],
  [
    "scoped",
    "Revisar decisão",
    "Registrar decisão",
    (root) => choose(root, "etapa-decision-decisao", "accept"),
  ],
  [
    "decided",
    "Revisar ações",
    "Registrar ações",
    (root) => choose(root, "etapa-actions-acao", "customer_anonymized"),
  ],
  [
    "executed",
    "Revisar resolução",
    "Registrar resolução",
    (root) => {
      const text = byId(root, "etapa-resolve-texto");
      text.value = "Conta apagada pelo dono";
      text.dispatch("input");
    },
  ],
];

describe("the steps of a data request", () => {
  it.each(STEPS)(
    "leaves the step open at %s in ink",
    async (stage, review, confirm, fill) => {
      const { root } = await mount(
        [json(privacyDetail(stage))],
        who("privacy_case:manage"),
        () => NOW,
        screenContext({ id: CASE, screen: "privacidade-caso" })
      );
      fill(root);

      await click(root, review);

      expectInk(root, confirm);
    }
  );
});
