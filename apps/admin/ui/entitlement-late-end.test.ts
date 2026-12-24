import { describe, expect, it } from "vitest";
import { allElements, buttons, visibleText } from "./test-dom";
import {
  type Answer,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";
import {
  END_UNKNOWN,
  NOTHING_ENDED,
  OUTCOME_NOT_RECORDED,
} from "./views/entitlements";

/**
 * Two ends of the same grant in flight: once one of them is confirmed, the screen keeps the confirmation alone,
 * whatever the other one answers and in whichever order.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const OTHER_GRANT = "0199c0c0-0000-7000-8000-0000000000a2";
const END = "Encerrar liberação temporária";
const CONFIRM_END = "Confirmar encerramento da liberação temporária";
const READ = "Ver liberações temporárias em vigor";
const REREAD = "Reler as liberações temporárias";
const ENDED = "Liberação temporária encerrada às 12:07.";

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

const unavailable = () => json({ error: "unavailable" }, 503);
const unreadableSuccess = () => json({});
const ended = (revoked = true, outcomeRecorded = true) =>
  json({ outcomeRecorded, revoked });
const notFound = () => json({ error: "not_found" }, 404);
const reportOf = (...ids: string[]) =>
  json({
    ...diagnostics({ id: STORE }),
    grants: ids.map((id) => ({
      expiresAt: "2026-11-02T15:00:00.000Z",
      flagValue: null,
      id,
      key: "variants.active.max",
      limitValue: 2000,
      revokedAt: null,
      startsAt: "2026-10-28T12:00:00.000Z",
    })),
  });

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return {
    answer,
    release: async (response: Response) => {
      release(response);
      await flush();
    },
  };
}

/** An end sent, its panel replaced, and a second end sent by the panel on screen; both unanswered. */
async function endedTwice(otherSecond = false) {
  const first = pending();
  const second = pending();
  const page = await mount(
    [
      json(detail()),
      reportOf(GRANT, OTHER_GRANT),
      first.answer,
      unavailable(),
      json(detail()),
      reportOf(GRANT, OTHER_GRANT),
      second.answer,
    ],
    json(OWNER),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );
  const click = async (text: string, last = false) => {
    const found = buttons(page.root, text);
    const target = last ? found.at(-1) : found[0];
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    target.click();
    await flush();
  };
  await click(READ);
  await click(END);
  await click(CONFIRM_END);
  // another section's write on the case, unanswered, offers the reread that remakes this panel
  await click("Fechar atendimento");
  await click("Revisar o fechamento");
  await click("Confirmar o fechamento do atendimento");
  await click("Recarregar o atendimento");
  await click(READ);
  await click(END, otherSecond);
  await click(CONFIRM_END);
  const panel = () => {
    const found = allElements(page.root).find(
      (element) => element.getAttribute("aria-labelledby") === "plano-titulo"
    );
    if (found === undefined) {
      throw new Error("no panel");
    }
    return found;
  };
  const said = () => visibleText(panel());
  return { ...page, click, first, panel, said, second };
}

const NOTHING_LEFT = [
  ["revoked: false", () => ended(false)],
  ["not found", notFound],
] as const;

const UNCERTAIN = [
  ["a 503", unavailable],
  ["an unreadable success", unreadableSuccess],
] as const;

describe("the second end answers that nothing was ended, before the first is confirmed", () => {
  for (const [name, nothing] of NOTHING_LEFT) {
    it(`leaves only the confirmation: ${name}`, async () => {
      const page = await endedTwice();
      page.queue.push(reportOf(OTHER_GRANT));
      await page.second.release(nothing());
      expect(page.said()).toContain(NOTHING_ENDED);
      expect(page.document.activeElement?.textContent).toBe(NOTHING_ENDED);
      page.queue.push(reportOf(OTHER_GRANT));
      await page.first.release(ended());

      expect(page.said()).toContain(ENDED);
      expect(page.said()).not.toContain(NOTHING_ENDED);
      // the sentence that had the focus is gone: the confirmation takes it
      expect(page.document.activeElement?.textContent).toBe(ENDED);
    });
  }

  it("leaves only the line about the missing record", async () => {
    const page = await endedTwice();
    page.queue.push(reportOf(OTHER_GRANT));
    await page.second.release(ended(false));
    page.queue.push(reportOf(OTHER_GRANT));
    await page.first.release(ended(true, false));

    expect(page.said()).toContain(OUTCOME_NOT_RECORDED);
    expect(page.said()).not.toContain(NOTHING_ENDED);
  });

  it("does not take the focus from what has it", async () => {
    const page = await endedTwice();
    page.queue.push(reportOf(OTHER_GRANT));
    await page.second.release(ended(false));
    const [give] = buttons(page.panel(), "Dar uma liberação temporária");
    give?.focus();
    page.queue.push(reportOf(OTHER_GRANT));
    await page.first.release(ended());

    expect(page.document.activeElement).toBe(give);
    expect(page.said()).not.toContain(NOTHING_ENDED);
  });

  it("keeps the line about a grant other than the one confirmed", async () => {
    const page = await endedTwice(true);
    page.queue.push(reportOf(GRANT));
    await page.second.release(ended(false));
    page.queue.push(reportOf());
    await page.first.release(ended());

    expect(page.said()).toContain(NOTHING_ENDED);
    expect(page.said()).toContain(ENDED);
  });
});

describe("the second end gets no certain answer after the first is confirmed", () => {
  for (const [name, uncertain] of UNCERTAIN) {
    it(`leaves the confirmation: ${name}`, async () => {
      const page = await endedTwice();
      page.queue.push(reportOf(OTHER_GRANT));
      await page.first.release(ended());
      expect(page.said()).toContain(ENDED);
      page.queue.push(reportOf(OTHER_GRANT));
      await page.second.release(uncertain());

      expect(page.said()).toContain(ENDED);
      expect(page.said()).not.toContain(END_UNKNOWN);
      expect(page.said().split(ENDED)).toHaveLength(2);
      expect(buttons(page.panel(), CONFIRM_END)).toHaveLength(0);
      expect(buttons(page.panel(), REREAD)).toHaveLength(0);
      expect(page.document.activeElement?.textContent).toBe(ENDED);
    });
  }

  it("still says it could not confirm the end of another grant", async () => {
    const page = await endedTwice(true);
    page.queue.push(reportOf(OTHER_GRANT));
    await page.first.release(ended());
    await page.second.release(unavailable());

    expect(page.said()).toContain(END_UNKNOWN);
  });

  it("is silent on a panel that was replaced too", async () => {
    const page = await endedTwice();
    page.queue.push(unavailable(), json(detail()));
    await page.click("Fechar atendimento");
    await page.click("Revisar o fechamento");
    await page.click("Confirmar o fechamento do atendimento");
    await page.click("Recarregar o atendimento");
    // the panel on screen says the first one's confirmation and reads the list
    page.queue.push(reportOf(OTHER_GRANT));
    await page.first.release(ended());
    await page.second.release(unavailable());

    expect(page.said()).toContain(ENDED);
    expect(page.said()).not.toContain(END_UNKNOWN);
  });
});
