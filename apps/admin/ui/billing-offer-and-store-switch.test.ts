import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  AMOUNT_CHANGED_AWAY,
  amountMismatchText,
  NO_CHARGE,
  OUTCOME_NOT_RECORDED,
  REFUND_HELD,
  RESULT_TEXT,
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
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  summary,
} from "./test-page";
import type { RefundWindowView, SupportCaseSummary } from "./types";

/**
 * The billing of a store at its edges: what is offered for each state and amount, what stays locked while a command
 * is on its way, and what survives a second read or the choice of another store.
 */

const STORE = "org-pro-1";
const OTHER_STORE = "org-pro-2";
const CASE_ID = "0199b0b0-0000-7000-8000-00000000000a";
const OTHER_CASE_ID = "0199b0b0-0000-7000-8000-00000000000b";
const REFUND = "Reembolsar R$ 249,00";
const LIST_CASES = "Ver atendimentos abertos desta loja";
const READ = "Ler a cobrança";
const WINDOW_TITLE = "Cobrança lida";

const supportCase = (
  organizationId = STORE,
  id = CASE_ID
): SupportCaseSummary => ({
  closedAt: null,
  id,
  kind: "support",
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId,
  organizationName: "Loja do Bruno",
  reason: "Dono pediu reembolso por e-mail",
  status: "open",
});

function billing(overrides: Partial<RefundWindowView> = {}): RefundWindowView {
  return {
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
  };
}

const cancelledRenewal: RefundWindowView["renewal"] = {
  accessUntil: "2026-11-25T02:59:59.999Z",
  renewsOn: null,
  resubscribeFrom: "2026-11-25T02:59:59.999Z",
  status: "cancelled",
};

const result = (name: string, status = 200, outcomeRecorded = true) =>
  json(
    status === 200
      ? { outcomeRecorded, result: name }
      : { error: name, outcomeRecorded, result: name },
    status
  );

const unavailable = () => json({ error: "unavailable" }, 503);

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

/** The Lojas screen with the first store chosen; `answers` follow that choice. */
async function chosen(answers: Answer[]) {
  const page = await mount(
    [
      json({
        next: null,
        organizations: [
          summary({ id: STORE, name: "Loja do Bruno" }),
          summary({ id: OTHER_STORE, name: "Loja da Carla" }),
        ],
      }),
      unavailable(),
      ...answers,
    ],
    json({
      ...OWNER,
      capabilities: [...OWNER.capabilities, "billing:refund"],
    })
  );
  await page.search("Loja");
  const section = allElements(page.root).find(
    (element) => element.getAttribute("aria-labelledby") === "reembolso-titulo"
  ) as FakeElement;
  const click = async (text: string, index = 0) => {
    const target = buttons(section, text)[index];
    if (target === undefined) {
      throw new Error(`no button ${text} at ${index}`);
    }
    target.click();
    await flush();
  };
  const choose = async (index: number) => {
    buttons(page.root, "Ver loja")[index]?.click();
    await flush();
  };
  const readCharge = async () => {
    await click(LIST_CASES);
    await click(READ);
  };
  const send = async (label: string, confirm: string) => {
    await click(label);
    const reason = byId(section, "cobranca-motivo");
    reason.value = "Pedido do dono";
    reason.dispatch("input");
    await click(confirm, label === confirm ? 1 : 0);
  };
  await choose(0);
  const windowReads = () =>
    page.calls.filter((call) => call.path.endsWith("/refund-window"));
  const titles = () => byTag(section, "h3").map((h) => h.textContent);
  return {
    ...page,
    choose,
    click,
    readCharge,
    section,
    send,
    titles,
    windowReads,
  };
}

/** A store chosen with its case listed and its billing read. */
async function read(view: RefundWindowView, answers: Answer[] = []) {
  const page = await chosen([
    json({ cases: [supportCase()], next: null }),
    json(view),
    ...answers,
  ]);
  await page.readCharge();
  return page;
}

const cancel = (page: Awaited<ReturnType<typeof chosen>>) =>
  page.send("Cancelar a renovação", "Confirmar o cancelamento da renovação");

describe("what the billing read offers", () => {
  it("offers no refund of a charge in force of zero", async () => {
    const page = await read(billing({ currentChargeAmount: "0.00" }));

    expect(buttons(page.section, "Reembolsar R$ 0,00")).toHaveLength(0);
    expect(visibleText(page.section)).toContain(NO_CHARGE);
  });

  it("offers the refund to a store in the grace period", async () => {
    const page = await read(billing({ state: "grace" }));

    expect(buttons(page.section, REFUND)).toHaveLength(1);
    expect(visibleText(page.section)).not.toContain(NO_CHARGE);
  });

  it("keeps the line of what is recorded when only the refund is left", async () => {
    const page = await read(billing({ renewal: cancelledRenewal }));

    expect(visibleText(page.section)).toContain(
      "Cada ação fica na auditoria com o seu e-mail e o atendimento; o motivo fica no registro de cobrança."
    );
  });

  it("opens no refund review when the read after amount_changed leaves nothing to refund", async () => {
    const page = await read(billing(), [
      result("amount_changed", 409),
      json(billing({ currentChargeAmount: null })),
    ]);
    await page.send(REFUND, REFUND);

    expect(page.windowReads()).toHaveLength(2);
    expect(visibleText(page.section)).not.toContain("Revise antes de");
    expect(byTag(page.section, "input")).toHaveLength(0);
  });
});

describe("while a command is on its way", () => {
  it("locks the read of the case, so the review is not thrown away by another read", async () => {
    const held = pending();
    const page = await read(billing(), [held.answer]);
    await cancel(page);

    const [readCase] = buttons(page.section, READ);
    expect(readCase?.getAttribute("aria-disabled")).toBe("true");
    await page.click(READ);
    expect(page.windowReads()).toHaveLength(1);
    expect(visibleText(page.section)).toContain(
      "Revise antes de cancelar a renovação"
    );
  });
});

describe("the answer of a command", () => {
  it("does not say the refund was asked as usual when the audit did not record it", async () => {
    const page = await read(billing(), [
      result("refund_requested", 200, false),
      json(billing()),
    ]);
    await page.send(REFUND, REFUND);

    expect(alertOf(page.section)?.textContent).toBe(OUTCOME_NOT_RECORDED);
  });

  it("still says what was done when the billing cannot be read again, and shows no stale charge", async () => {
    const page = await read(billing(), [result("cancelled"), unavailable()]);
    await cancel(page);

    const done = RESULT_TEXT.cancelled({ accessUntil: null, amount: "" });
    expect(alertOf(page.section)?.textContent).toBe(
      `${done} Não foi possível ler a cobrança de novo: ${PROBLEM_TEXT.unavailable}`
    );
    expect(page.titles()).not.toContain(WINDOW_TITLE);
    expect(buttons(page.section, REFUND)).toHaveLength(0);
  });

  it("says the Admin failed when the read is refused as malformed, not that a search was refused", async () => {
    const page = await chosen([
      json({ cases: [supportCase()], next: null }),
      json({ error: "invalid_request" }, 400),
    ]);
    await page.readCharge();

    expect(alertOf(page.section)?.textContent).toBe(PROBLEM_TEXT.failed);
  });

  it("takes the charge off the page while another case's read is asked and after it fails", async () => {
    const held = pending();
    const page = await chosen([
      json({
        cases: [supportCase(), supportCase(STORE, OTHER_CASE_ID)],
        next: null,
      }),
      json(billing()),
      held.answer,
    ]);
    await page.readCharge();
    expect(page.titles()).toContain(WINDOW_TITLE);
    await page.click(READ, 1);
    expect(page.titles()).not.toContain(WINDOW_TITLE);
    held.release(unavailable());
    await flush();

    expect(page.titles()).not.toContain(WINDOW_TITLE);
    expect(buttons(page.section, REFUND)).toHaveLength(0);
  });
});

describe("when another store is chosen", () => {
  it("clears what was said about the store before", async () => {
    const page = await read(billing(), [unavailable()]);
    expect(visibleText(page.section)).toContain("Cobrança lida.");
    await page.choose(1);

    expect(visibleText(page.section)).not.toContain("Cobrança lida");
  });

  it("drops the billing of the store before that arrives late, and still reads the new one", async () => {
    const held = pending();
    const page = await chosen([
      json({ cases: [supportCase()], next: null }),
      held.answer,
      unavailable(),
      json({
        cases: [supportCase(OTHER_STORE, OTHER_CASE_ID)],
        next: null,
      }),
      json(billing()),
    ]);
    await page.readCharge();
    await page.choose(1);
    held.release(json(billing()));
    await flush();

    expect(page.titles()).not.toContain(WINDOW_TITLE);
    await page.readCharge();
    expect(page.windowReads()).toHaveLength(2);
    expect(page.titles()).toContain(WINDOW_TITLE);
  });

  for (const [name, said] of [
    ["amount_changed", AMOUNT_CHANGED_AWAY],
    ["amount_mismatch", amountMismatchText(null)],
  ] as const) {
    it(`says what ${name} did to the store left behind, without reading an amount`, async () => {
      const held = pending();
      const page = await read(billing(), [held.answer, unavailable()]);
      await page.send(REFUND, REFUND);
      await page.choose(1);
      held.release(result(name, 409));
      await flush();

      expect(alertOf(page.section)?.textContent).toBe(
        `Loja Loja do Bruno: ${said}`
      );
    });
  }

  it("keeps the refund held for the store whose mismatch arrived after it was left", async () => {
    const held = pending();
    const page = await read(billing(), [
      held.answer,
      unavailable(),
      unavailable(),
      json({ cases: [supportCase()], next: null }),
      json(billing()),
    ]);
    await page.send(REFUND, REFUND);
    await page.choose(1);
    held.release(result("amount_mismatch", 409));
    await flush();
    await page.choose(0);
    await page.readCharge();

    expect(page.titles()).toContain(WINDOW_TITLE);
    expect(buttons(page.section, REFUND)).toHaveLength(0);
    expect(visibleText(page.section)).toContain(REFUND_HELD);
  });
});
