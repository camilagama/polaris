import { describe, expect, it } from "vitest";
import { amountChangedText, CASE_GONE } from "./refund-words";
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
  flush,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";
import type { RefundWindowView, SupportCaseSummary } from "./types";

const STORE = "org-pro-1";
const CASE_ID = "0199b0b0-0000-7000-8000-00000000000a";
const LIST_BUTTON = "Ver atendimentos abertos desta loja";
const READ_BUTTON = "Ler a cobrança";
const REFUND_BUTTON = "Reembolsar R$ 249,00";
const RELOAD = /recarregue/i;

const supportCase = (): SupportCaseSummary => ({
  closedAt: null,
  id: CASE_ID,
  kind: "support",
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId: STORE,
  organizationName: "Loja do Bruno",
  reason: "Dono pediu reembolso por e-mail",
  status: "open",
});

const billing = (): RefundWindowView => ({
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
});

const sectionOf = (root: FakeElement) =>
  allElements(root).find(
    (element) => element.getAttribute("aria-labelledby") === "reembolso-titulo"
  ) as FakeElement;

async function read(answers: Answer[]) {
  const page = await mount(
    [
      json({
        next: null,
        organizations: [summary({ id: STORE, name: "Loja do Bruno" })],
      }),
      json({ error: "unavailable" }, 503),
      json({ cases: [supportCase()], next: null }),
      json(billing()),
      ...answers,
    ],
    json({ ...OWNER, capabilities: [...OWNER.capabilities, "billing:refund"] }),
    undefined,
    screenContext({ environment: "staging" })
  );
  await page.search("Loja");
  buttons(page.root, "Ver loja")[0]?.click();
  await flush();
  const section = sectionOf(page.root);
  buttons(section, LIST_BUTTON)[0]?.click();
  await flush();
  buttons(section, READ_BUTTON)[0]?.click();
  await flush();
  const commands = () =>
    page.calls.filter((call) => call.path.includes("/billing/"));
  const callsAfter = (from: number) =>
    page.calls.slice(from).map((call) => `${call.init.method} ${call.path}`);
  const confirmRefund = async () => {
    buttons(section, REFUND_BUTTON)[0]?.click();
    const field = byId(section, "cobranca-motivo");
    field.value = "Cobrança em duplicidade";
    field.dispatch("input");
    buttons(section, REFUND_BUTTON)[1]?.click();
    await flush();
  };
  return { ...page, callsAfter, commands, confirmRefund, section };
}

describe("two refusals of the billing area point at the button that is on the screen", () => {
  it("CASE_GONE does not say to reload the page and names the list button", () => {
    expect(CASE_GONE).not.toMatch(RELOAD);
    expect(CASE_GONE).toBe(
      `O atendimento não está aberto ou não é desta loja. Nada foi feito. Toque em "${LIST_BUTTON}" e escolha outro.`
    );
  });

  it("amount_changed with the same amount does not say to reload the page and names the read button", () => {
    const text = amountChangedText("R$ 249,00", true);
    expect(text).not.toMatch(RELOAD);
    expect(text).toBe(
      "O valor da cobrança em vigor mudou desde a leitura, mas a nova leitura trouxe o mesmo valor (R$ 249,00). Nada foi feito. Leia a cobrança de novo antes de tentar outra vez."
    );
  });

  it("after the 404 refusal, the list button only lists again, the closed case is gone and no command repeats", async () => {
    const page = await read([
      json({ error: "not_found" }, 404),
      json({ cases: [], next: null }),
    ]);
    buttons(page.section, "Cancelar a renovação")[0]?.click();
    const field = byId(page.section, "cobranca-motivo");
    field.value = "O dono pediu o cancelamento por e-mail";
    field.dispatch("input");
    buttons(page.section, "Confirmar o cancelamento da renovação")[0]?.click();
    await flush();
    expect(alertOf(page.section)?.textContent).toBe(CASE_GONE);
    expect(buttons(page.section, READ_BUTTON)).toHaveLength(1);
    expect(page.commands()).toHaveLength(1);

    const before = page.calls.length;
    const list = buttons(page.section, LIST_BUTTON)[0] as FakeElement;
    expect(list.getAttribute("aria-disabled")).toBe("false");
    list.click();
    await flush();

    expect(page.callsAfter(before)).toEqual([
      `GET /api/support-cases?kind=support&limit=50&organizationId=${STORE}&status=open`,
    ]);
    expect(page.commands()).toHaveLength(1);
    expect(visibleText(page.section)).toContain(
      "Nenhum atendimento aberto desta loja."
    );
    expect(buttons(page.section, READ_BUTTON)).toEqual([]);
  });

  it("after the same-amount refusal, the read button reads once and sends no command", async () => {
    const page = await read([
      json({ error: "amount_changed", result: "amount_changed" }, 409),
      json(billing()),
      json(billing()),
    ]);
    await page.confirmRefund();
    expect(alertOf(page.section)?.textContent).toBe(
      amountChangedText("R$ 249,00", true)
    );
    expect(page.commands()).toHaveLength(1);

    const before = page.calls.length;
    const reread = buttons(page.section, READ_BUTTON)[0] as FakeElement;
    expect(reread.getAttribute("aria-disabled")).toBe("false");
    reread.click();
    await flush();

    expect(page.callsAfter(before)).toEqual([
      `POST /api/support-cases/${CASE_ID}/refund-window`,
    ]);
    expect(page.commands()).toHaveLength(1);
  });
});
