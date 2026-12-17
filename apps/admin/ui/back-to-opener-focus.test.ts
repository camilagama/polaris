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
  summary,
} from "./test-page";
import type {
  RefundWindowView,
  SupportCaseDetail,
  SupportCaseSummary,
} from "./types";

/**
 * "Voltar" in a review gives the focus back to the button that opened it: the billing's cancel or refund button, and
 * the "Encerrar" of the very grant that was being ended, also when the list was read again with the review open.
 */

const BILLING_STORE = "org-pro-1";
const BILLING_CASE = "0199b0b0-0000-7000-8000-00000000000a";
const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const FIRST_GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const SECOND_GRANT = "0199c0c0-0000-7000-8000-0000000000a2";
const WITH_REFUND = [...OWNER.capabilities, "billing:refund"];
const CANCEL = "Cancelar a renovação";
const END = "Encerrar liberação temporária";
const GIVE = "Dar uma liberação temporária";

const billingCase = (): SupportCaseSummary => ({
  closedAt: null,
  id: BILLING_CASE,
  kind: "support",
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId: BILLING_STORE,
  organizationName: "Loja do Bruno",
  reason: "Dono pediu reembolso por e-mail",
  status: "open",
});

const billing = (
  overrides: Partial<RefundWindowView> = {}
): RefundWindowView => ({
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
  ...overrides,
});

const sectionOf = (root: FakeElement) =>
  allElements(root).find(
    (element) => element.getAttribute("aria-labelledby") === "reembolso-titulo"
  ) as FakeElement;

const only = (root: FakeElement, text: string): FakeElement => {
  const found = buttons(root, text);
  if (found.length !== 1 || found[0] === undefined) {
    throw new Error(`${found.length} buttons ${text}`);
  }
  return found[0];
};

async function openBilling(answers: Answer[] = []) {
  const page = await mount(
    [
      json({
        next: null,
        organizations: [summary({ id: BILLING_STORE, name: "Loja do Bruno" })],
      }),
      json({ error: "unavailable" }, 503),
      json({ cases: [billingCase()], next: null }),
      json(billing()),
      ...answers,
    ],
    json({ ...OWNER, capabilities: WITH_REFUND }),
    undefined,
    screenContext({ environment: "staging" })
  );
  await page.search("Loja");
  buttons(page.root, "Ver loja")[0]?.click();
  await flush();
  const section = sectionOf(page.root);
  buttons(section, "Ver atendimentos abertos desta loja")[0]?.click();
  await flush();
  buttons(section, "Ler a cobrança")[0]?.click();
  await flush();
  return { ...page, section };
}

const commands = (calls: Call[]) =>
  calls.filter((call) => call.path.includes("/billing/"));

describe("Voltar in the billing review", () => {
  it("leaves the focus on Reembolsar when the refund review is closed with both buttons on screen", async () => {
    const page = await openBilling();
    const refund = only(page.section, "Reembolsar R$ 249,00");
    expect(buttons(page.section, CANCEL)).toHaveLength(1);

    refund.click();
    only(page.section, "Voltar").click();

    expect(page.document.activeElement).toBe(refund);
    expect(commands(page.calls)).toHaveLength(0);
  });

  it("leaves the focus on the cancel button when the cancel review is closed", async () => {
    const page = await openBilling();
    const cancel = only(page.section, CANCEL);

    cancel.click();
    only(page.section, "Voltar").click();

    expect(page.document.activeElement).toBe(cancel);
    expect(commands(page.calls)).toHaveLength(0);
  });

  it("leaves the focus on Reembolsar when the review was opened again by the screen after the amount changed", async () => {
    const page = await openBilling([
      json(
        {
          error: "amount_changed",
          outcomeRecorded: true,
          result: "amount_changed",
        },
        409
      ),
      json(billing({ currentChargeAmount: "199.00" })),
    ]);
    only(page.section, "Reembolsar R$ 249,00").click();
    byId(page.section, "cobranca-motivo").value = "Cobrança em duplicidade";
    buttons(page.section, "Reembolsar R$ 249,00")[1]?.click();
    await flush();
    expect(visibleText(page.section)).toContain("Revise antes de reembolsar");
    expect(commands(page.calls)).toHaveLength(1);

    only(page.section, "Voltar").click();

    const reopened = only(page.section, "Reembolsar R$ 199,00");
    expect(page.document.activeElement).toBe(reopened);
    expect(commands(page.calls)).toHaveLength(1);
  });
});

const detail = (): SupportCaseDetail => ({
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
    reason: "Dono pediu mais variantes por uma semana",
    resolution: null,
    status: "open",
  },
  grants: [],
});

const inForce = (id: string, key: string) => ({
  expiresAt: "2026-11-02T15:00:00.000Z",
  flagValue: null,
  id,
  key,
  limitValue: 2000,
  revokedAt: null,
  startsAt: "2026-10-28T12:00:00.000Z",
});

const FIRST = inForce(FIRST_GRANT, "variants.active.max");
const SECOND = inForce(SECOND_GRANT, "goals.active.max");

const report = (grants: unknown[]) =>
  json({ ...diagnostics({ id: STORE }), grants });

const SECOND_END = "Encerrar liberação temporária de Metas ativas";

async function openList(more: Answer[] = []) {
  const mounted = await mount(
    [json(detail()), report([FIRST, SECOND]), ...more],
    json(OWNER),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );
  buttons(mounted.root, "Ver liberações temporárias em vigor")[0]?.click();
  await flush();
  return mounted;
}

const endButtonOf = (root: FakeElement, label: string) => {
  const found = allElements(root).filter(
    (element) =>
      element.tagName === "button" &&
      element.getAttribute("aria-label") === label
  );
  if (found.length !== 1 || found[0] === undefined) {
    throw new Error(`${found.length} buttons ${label}`);
  }
  return found[0];
};

const writes = (calls: Call[]) =>
  calls.filter((call) => call.init.method !== "GET");

describe("Voltar in the review of ending a grant", () => {
  it("leaves the focus on the Encerrar of the second grant when its review is closed", async () => {
    const mounted = await openList();
    expect(buttons(mounted.root, END)).toHaveLength(2);
    const second = endButtonOf(mounted.root, SECOND_END);

    second.click();
    only(mounted.root, "Voltar").click();

    expect(mounted.document.activeElement).toBe(second);
    expect(writes(mounted.calls)).toHaveLength(0);
  });

  it("leaves the focus on the Encerrar of the second grant after the list was read again with its review open", async () => {
    const mounted = await openList([report([FIRST, SECOND])]);
    const before = endButtonOf(mounted.root, SECOND_END);
    before.click();

    buttons(mounted.root, "Atualizar liberações temporárias")[0]?.click();
    await flush();
    const after = endButtonOf(mounted.root, SECOND_END);
    expect(after).not.toBe(before);
    only(mounted.root, "Voltar").click();

    expect(mounted.document.activeElement).toBe(after);
    expect(writes(mounted.calls)).toHaveLength(0);
  });

  it("leaves the focus on Dar uma liberação temporária when the grant is no longer listed", async () => {
    const mounted = await openList([report([FIRST])]);
    endButtonOf(mounted.root, SECOND_END).click();

    buttons(mounted.root, "Atualizar liberações temporárias")[0]?.click();
    await flush();
    expect(buttons(mounted.root, END)).toHaveLength(1);
    only(mounted.root, "Voltar").click();

    expect(mounted.document.activeElement).toBe(only(mounted.root, GIVE));
    expect(writes(mounted.calls)).toHaveLength(0);
  });
});
