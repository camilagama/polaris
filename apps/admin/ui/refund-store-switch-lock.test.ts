import { describe, expect, it } from "vitest";
import { RESULT_TEXT } from "./refund-words";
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
  summary,
} from "./test-page";
import type { RefundWindowView, SupportCaseSummary } from "./types";

/**
 * The late answer of a command of the store left behind: it is said, and it does not touch the buttons of the store on
 * the screen, which has its own command or read on its way.
 */

const STORE_A = "org-pro-1";
const STORE_B = "org-pro-2";
const CASE_A = "0199b0b0-0000-7000-8000-00000000000a";
const CASE_B = "0199b0b0-0000-7000-8000-00000000000b";
const READ = "Ler a cobrança";
const CANCEL = "Cancelar a renovação";
const CONFIRM = "Confirmar o cancelamento da renovação";
const DONE = RESULT_TEXT.cancelled({ accessUntil: null, amount: "" });

const cases = (organizationId: string, id: string) => {
  const open: SupportCaseSummary = {
    closedAt: null,
    id,
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    organizationId,
    organizationName: "Loja",
    reason: "Dono pediu o cancelamento por e-mail",
    status: "open",
  };
  return json({ cases: [open], next: null });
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

const cancelled = () =>
  json({ outcomeRecorded: true, result: "cancelled" }, 200);
const unavailable = () => json({ error: "unavailable" }, 503);

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

/** Store A with a cancellation on its way, then store B chosen with its case listed; `answers` follow that list. */
async function leftWithCommandOnTheWay(late: Answer, answers: Answer[]) {
  const page = await mount(
    [
      json({
        next: null,
        organizations: [
          summary({ id: STORE_A, name: "Loja do Bruno" }),
          summary({ id: STORE_B, name: "Loja da Carla" }),
        ],
      }),
      unavailable(),
      cases(STORE_A, CASE_A),
      json(billing),
      late,
      unavailable(),
      cases(STORE_B, CASE_B),
      ...answers,
    ],
    json(OWNER)
  );
  await page.search("Loja");
  const section = allElements(page.root).find(
    (element) => element.getAttribute("aria-labelledby") === "reembolso-titulo"
  ) as FakeElement;
  const click = async (text: string, root: FakeElement = section) => {
    const [target] = buttons(root, text);
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    target.click();
    await flush();
  };
  const choose = async (index: number) => {
    buttons(page.root, "Ver loja")[index]?.click();
    await flush();
  };
  const cancel = async () => {
    await click(CANCEL);
    byId(section, "cobranca-motivo").value = "Pedido do dono";
    await click(CONFIRM);
  };
  const listAndRead = async () => {
    await click("Ver atendimentos abertos desta loja");
    await click(READ);
  };
  await choose(0);
  await listAndRead();
  await cancel();
  await choose(1);
  await click("Ver atendimentos abertos desta loja");
  const readsOfB = () =>
    page.calls.filter((call) => call.path.includes(`${CASE_B}/refund-window`));
  const readDisabled = () =>
    buttons(section, READ)[0]?.getAttribute("aria-disabled");
  return { cancel, click, readDisabled, readsOfB, section };
}

describe("the late answer of a command of the store left behind", () => {
  it("does not release the store on the screen while its own command is on its way", async () => {
    const lateA = pending();
    const commandB = pending();
    const page = await leftWithCommandOnTheWay(lateA.answer, [
      json(billing),
      commandB.answer,
      json(billing),
    ]);
    await page.click(READ);
    await page.cancel();

    lateA.release(cancelled());
    await flush();

    expect(alertOf(page.section)?.textContent).toBe(
      `Loja Loja do Bruno: ${DONE}`
    );
    expect(page.readDisabled()).toBe("true");
    await page.click(READ);
    expect(page.readsOfB()).toHaveLength(1);

    commandB.release(cancelled());
    await flush();

    expect(alertOf(page.section)).toBeUndefined();
    expect(visibleText(page.section)).toContain(DONE);
    expect(page.readDisabled()).toBe("false");
    expect(page.readsOfB()).toHaveLength(2);
  });

  it("does not let the store on the screen ask its read twice", async () => {
    const lateA = pending();
    const readB = pending();
    const page = await leftWithCommandOnTheWay(lateA.answer, [readB.answer]);
    expect(page.readDisabled()).toBe("false");
    await page.click(READ);

    lateA.release(cancelled());
    await flush();
    await page.click(READ);

    expect(page.readsOfB()).toHaveLength(1);
    expect(page.readDisabled()).toBe("true");
    readB.release(json(billing));
    await flush();
    expect(page.readDisabled()).toBe("false");
    expect(page.readsOfB()).toHaveLength(1);
  });
});
