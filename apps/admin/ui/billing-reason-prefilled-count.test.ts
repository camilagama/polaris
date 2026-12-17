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

/**
 * The refund's confirmation opens again with the Motivo already filled when the amount in force changed between the
 * read and the click. The counter of that filled Motivo is the number the page validates and sends.
 */

const STORE = "org-pro-1";
const CASE_ID = "0199b0b0-0000-7000-8000-00000000000a";
const FIRST_LABEL = "Reembolsar R$ 249,00";
const SECOND_LABEL = "Reembolsar R$ 199,00";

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

const billing = (currentChargeAmount = "249.00"): RefundWindowView => ({
  currentChargeAmount,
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

const amountChanged = () =>
  json(
    {
      error: "amount_changed",
      outcomeRecorded: true,
      result: "amount_changed",
    },
    409
  );

async function refundReopened(reason: string, ...after: Answer[]) {
  const page = await mount(
    [
      json({
        next: null,
        organizations: [summary({ id: STORE, name: "Loja do Bruno" })],
      }),
      json({ error: "unavailable" }, 503),
      json({ cases: [supportCase()], next: null }),
      json(billing()),
      amountChanged(),
      json(billing("199.00")),
      ...after,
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

  const field = () => byId(section, "cobranca-motivo");
  const type = (text: string) => {
    field().value = text;
    field().dispatch("input");
  };
  const commands = (): Call[] =>
    page.calls.filter((call) => call.path.includes("/billing/"));
  const sent = (index: number) =>
    JSON.parse(String(commands()[index]?.init.body)).reason as string;

  buttons(section, FIRST_LABEL)[0]?.click();
  type(reason);
  buttons(section, FIRST_LABEL)[1]?.click();
  await flush();

  return {
    ...page,
    commands,
    counter: () => byId(section, "cobranca-motivo-contador").textContent,
    field,
    section,
    sent,
    type,
  };
}

const said = (length: number) => `${length} de ${MAX_REASON_LENGTH} caracteres`;
const lengthOf = (text: string) => [...text].length;

describe("the counter of a Motivo that opens already filled", () => {
  it("shows the length of the text that was sent, without the spaces at the ends the operator had typed", async () => {
    const page = await refundReopened("  Cobrança em duplicidade  ");

    const first = page.sent(0);
    expect(first).toBe("Cobrança em duplicidade");
    expect(page.field().value).toBe(first);
    expect(page.counter()).toBe(said(lengthOf(first)));
    expect(page.counter()).not.toBe(said(0));
  });

  it("counts the filled text again as the validation does when spaces are put around it, and sends what it counted", async () => {
    const page = await refundReopened(
      "  Cobrança em duplicidade  ",
      json({ outcomeRecorded: true, result: "refund_requested" }),
      json(billing("199.00"))
    );
    const filled = page.field().value;

    page.type(`   ${filled}   `);
    expect(page.counter()).toBe(said(lengthOf(filled)));

    page.type("     ");
    expect(page.counter()).toBe(said(0));

    page.type(`  ${filled}  `);
    buttons(page.section, SECOND_LABEL)[1]?.click();
    await flush();

    expect(page.commands()).toHaveLength(2);
    expect(page.sent(1)).toBe(filled);
  });

  it("says 300 for a filled text of 300 characters, and the next command carries it", async () => {
    const long = "x".repeat(MAX_REASON_LENGTH);
    const page = await refundReopened(
      ` ${long} `,
      json({ outcomeRecorded: true, result: "refund_requested" }),
      json(billing("199.00"))
    );

    expect(page.counter()).toBe(said(MAX_REASON_LENGTH));

    buttons(page.section, SECOND_LABEL)[1]?.click();
    await flush();

    expect(page.commands()).toHaveLength(2);
    expect(page.sent(1)).toBe(long);
  });
});
