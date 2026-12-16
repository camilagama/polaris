import { describe, expect, it } from "vitest";
import {
  MAYBE_SENT_HINT,
  REREAD_BUTTON,
  RETRY_BUTTON,
  UNKNOWN_HINT,
} from "./refund-words";
import {
  allElements,
  buttons,
  byId,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  type Call,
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
const CANCEL_CONFIRM = "Confirmar o cancelamento da renovação";
const REFUND_CONFIRM = "Reembolsar R$ 249,00";
const WITH_REFUND = [...OWNER.capabilities, "billing:refund"];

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
  const commands = () =>
    page.calls.filter((call) => call.path.includes("/billing/"));
  const bodyOf = (call: Call | undefined) =>
    JSON.parse(String(call?.init.body)) as Record<string, unknown>;
  const type = (reason: string) => {
    const field = byId(section, "cobranca-motivo");
    field.value = reason;
    field.dispatch("input");
  };
  return { ...page, bodyOf, commands, section, type };
}

type Page = Awaited<ReturnType<typeof read>>;

const KINDS = [
  {
    confirm: CANCEL_CONFIRM,
    name: "cancel",
    open: (page: Page) =>
      buttons(page.section, "Cancelar a renovação")[0]?.click(),
    reason: "O dono pediu o cancelamento por e-mail",
  },
  {
    confirm: REFUND_CONFIRM,
    name: "refund",
    open: (page: Page) => buttons(page.section, REFUND_CONFIRM)[0]?.click(),
    reason: "Cobrança em duplicidade",
  },
] as const;

const confirmButton = (page: Page, confirm: string) =>
  buttons(page.section, confirm).at(-1) as FakeElement;

const unknownAnswer = () =>
  json(
    {
      error: "provider_unavailable",
      outcomeRecorded: false,
      result: "provider_unavailable",
    },
    503
  );
const inProgressAnswer = () =>
  json(
    {
      error: "command_in_progress",
      outcomeRecorded: true,
      result: "command_in_progress",
    },
    409
  );
const limited = () => json({ error: "rate_limited" }, 429);

const countOf = (page: Page, text: string) =>
  byTag(page.section, "p").filter((element) => element.textContent === text)
    .length;

const rereadButtons = (page: Page) => buttons(page.section, REREAD_BUTTON);

describe("a repeat after an uncertain result is always the same request", () => {
  for (const kind of KINDS) {
    it(`${kind.name}: uncertain, then 429, then another attempt: the three sends carry the same command ID and reason`, async () => {
      const page = await read([
        unknownAnswer(),
        limited(),
        json({ error: "unavailable" }, 503),
      ]);
      kind.open(page);
      page.type(kind.reason);
      confirmButton(page, kind.confirm).click();
      await flush();
      buttons(page.section, RETRY_BUTTON)[0]?.click();
      await flush();
      buttons(page.section, RETRY_BUTTON)[0]?.click();
      await flush();
      const [first, second, third] = page.commands();
      expect(page.commands()).toHaveLength(3);
      expect(page.bodyOf(second)).toEqual(page.bodyOf(first));
      expect(page.bodyOf(third)).toEqual(page.bodyOf(first));
      expect(page.bodyOf(first).reason).toBe(kind.reason);
    });

    it(`${kind.name}: a 429 on the first send still makes the next attempt a new command`, async () => {
      const page = await read([limited(), json({ error: "unavailable" }, 503)]);
      kind.open(page);
      page.type(kind.reason);
      confirmButton(page, kind.confirm).click();
      await flush();
      confirmButton(page, kind.confirm).click();
      await flush();
      const [first, second] = page.commands();
      expect(page.bodyOf(second).commandId).not.toBe(
        page.bodyOf(first).commandId
      );
    });

    it(`${kind.name}: command_in_progress and then a network failure show the hint and "Reler a cobrança" once, and another failure does not repeat them`, async () => {
      const page = await read([
        inProgressAnswer(),
        new Error("offline"),
        new Error("offline"),
      ]);
      kind.open(page);
      page.type(kind.reason);
      confirmButton(page, kind.confirm).click();
      await flush();
      expect(rereadButtons(page)).toHaveLength(0);
      confirmButton(page, kind.confirm).click();
      await flush();
      expect(rereadButtons(page)).toHaveLength(1);
      expect(countOf(page, MAYBE_SENT_HINT)).toBe(1);
      buttons(page.section, RETRY_BUTTON)[0]?.click();
      await flush();
      expect(rereadButtons(page)).toHaveLength(1);
      expect(countOf(page, MAYBE_SENT_HINT)).toBe(1);
      expect(visibleText(page.section)).not.toContain(UNKNOWN_HINT);
    });
  }
});
