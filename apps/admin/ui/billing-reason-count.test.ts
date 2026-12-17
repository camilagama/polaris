import { describe, expect, it } from "vitest";
import { MAX_REASON_LENGTH } from "./grant-limits";
import { allElements, buttons, byId, type FakeElement } from "./test-dom";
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
const CANCEL_OPEN = "Cancelar a renovação";
const CANCEL_CONFIRM = "Confirmar o cancelamento da renovação";
const REFUND_LABEL = "Reembolsar R$ 249,00";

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

async function read(answers: Answer[] = []) {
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
  buttons(section, "Ver atendimentos abertos desta loja")[0]?.click();
  await flush();
  buttons(section, "Ler a cobrança")[0]?.click();
  await flush();
  const commands = (): Call[] =>
    page.calls.filter((call) => call.path.includes("/billing/"));
  const type = (reason: string) => {
    const field = byId(section, "cobranca-motivo");
    field.value = reason;
    field.dispatch("input");
  };
  const counter = () => byId(section, "cobranca-motivo-contador").textContent;
  const error = () => byId(section, "cobranca-motivo-erro").textContent;
  return { ...page, commands, counter, error, section, type };
}

type Page = Awaited<ReturnType<typeof read>>;

const KINDS = [
  {
    confirmButton: (page: Page) => buttons(page.section, CANCEL_CONFIRM)[0],
    name: "cancel",
    open: (page: Page) => buttons(page.section, CANCEL_OPEN)[0]?.click(),
  },
  {
    confirmButton: (page: Page) => buttons(page.section, REFUND_LABEL)[1],
    name: "refund",
    open: (page: Page) => buttons(page.section, REFUND_LABEL)[0]?.click(),
  },
] as const;

const said = (length: number) => `${length} de ${MAX_REASON_LENGTH} caracteres`;

describe.each(KINDS)(
  "the counter of the $name reason counts the text that will be sent",
  (kind) => {
    it("ignores the spaces at the ends, and only spaces is 0", async () => {
      const page = await read();
      kind.open(page);

      page.type("  abc  ");
      expect(page.counter()).toBe(said(3));

      page.type("     ");
      expect(page.counter()).toBe(said(0));
    });

    it("says 300 for 300 characters and a trailing space, and the reason is accepted", async () => {
      const page = await read([
        json({ outcomeRecorded: true, result: "cancelled" }),
      ]);
      kind.open(page);
      page.type(`${"x".repeat(MAX_REASON_LENGTH)} `);

      expect(page.counter()).toBe(said(MAX_REASON_LENGTH));

      kind.confirmButton(page)?.click();
      await flush();

      expect(page.commands()).toHaveLength(1);
      expect(JSON.parse(String(page.commands()[0]?.init.body)).reason).toBe(
        "x".repeat(MAX_REASON_LENGTH)
      );
    });

    it("says 301 for 301 characters and refuses, as before", async () => {
      const page = await read();
      kind.open(page);
      page.type(` ${"x".repeat(MAX_REASON_LENGTH + 1)}`);

      expect(page.counter()).toBe(said(MAX_REASON_LENGTH + 1));

      kind.confirmButton(page)?.click();
      await flush();

      expect(page.error()).toBe(
        `O motivo aceita até ${MAX_REASON_LENGTH} caracteres.`
      );
      expect(page.commands()).toEqual([]);
    });
  }
);
