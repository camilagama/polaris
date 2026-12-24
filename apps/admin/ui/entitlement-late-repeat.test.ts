import { describe, expect, it } from "vitest";
import { allElements, buttons, byId, visibleText } from "./test-dom";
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
  GRANT_UNKNOWN,
  NOTHING_ENDED,
  OUTCOME_NOT_RECORDED,
} from "./views/entitlements";

/**
 * A late answer speaks only until the next send, and an end that found nothing left to end does not deny an end of the
 * same grant that this screen already saw succeed.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const OTHER_GRANT = "0199c0c0-0000-7000-8000-0000000000a2";
const GIVE = "Dar uma liberação temporária";
const END = "Encerrar liberação temporária";
const CONFIRM_END = "Confirmar encerramento da liberação temporária";
const READ = "Ver liberações temporárias em vigor";
const SENDING_END = "Encerrando a liberação temporária…";
const GIVEN =
  "Liberação temporária dada às 12:07. A data em que acaba é a da lista.";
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
const granted = () => json({ created: true, id: GRANT, outcomeRecorded: true });
const ended = (revoked = true, outcomeRecorded = true) =>
  json({ outcomeRecorded, revoked });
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

async function open(answers: Answer[]) {
  const page = await mount(
    [json(detail()), ...answers],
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
  const giveGrant = async (reason = "Compensação pela queda") => {
    await click(GIVE);
    const key = byId(page.root, "concessao-chave");
    key.value = "variants.active.max";
    key.dispatch("change");
    byId(page.root, "concessao-valor").value = "2000";
    byId(page.root, "concessao-horas").value = "48";
    byId(page.root, "concessao-motivo").value = reason;
    await click("Revisar a liberação temporária");
    await click("Confirmar liberação temporária");
  };
  const endGrant = async () => {
    await click(END);
    await click(CONFIRM_END);
  };
  /** Another section's write on the case, unanswered, offers the reread that remakes this panel. */
  const readCaseAgain = async () => {
    await click("Fechar atendimento");
    await click("Revisar o fechamento");
    await click("Confirmar o fechamento do atendimento");
    await click("Recarregar o atendimento");
  };
  const writes = (method: "DELETE" | "POST") =>
    page.calls.filter(
      (call) =>
        call.init.method === method && call.path.includes("/entitlement-grants")
    );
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
  return {
    ...page,
    click,
    endGrant,
    giveGrant,
    panel,
    readCaseAgain,
    said,
    writes,
  };
}

/**
 * A grant sent, its panel replaced, and its answer arriving while the case is read again and that read fails: the panel
 * on screen says it, and stays.
 */
async function saidThenReadFailed(answer: Response) {
  const sent = pending();
  const reread = pending();
  const page = await open([
    sent.answer,
    unavailable(),
    json(detail()),
    unavailable(),
    reread.answer,
  ]);
  await page.giveGrant();
  await page.readCaseAgain();
  await page.readCaseAgain();
  const shown = page.panel();
  // only a success reads the list again
  if (answer.ok) {
    page.queue.push(reportOf(GRANT));
  }
  await sent.release(answer);
  await reread.release(unavailable());
  expect(page.panel()).toBe(shown);
  return page;
}

describe("a late answer after the next send", () => {
  for (const [name, answer, text] of [
    ["success", granted(), GIVEN],
    ["lack of a certain answer", unavailable(), GRANT_UNKNOWN],
  ] as const) {
    it(`is not said again on the next panel once another grant was sent: ${name}`, async () => {
      const page = await saidThenReadFailed(answer);
      expect(page.said()).toContain(text);
      page.queue.push(pending().answer);
      await page.giveGrant("Outra compensação");
      const shown = page.panel();
      page.queue.push(json(detail()));
      await page.click("Recarregar o atendimento");

      expect(page.panel()).not.toBe(shown);
      expect(page.writes("POST")).toHaveLength(2);
      expect(page.said()).not.toContain(text);
    });
  }

  it("is not said again on the next panel once an end was sent", async () => {
    const page = await saidThenReadFailed(granted());
    expect(page.said()).toContain(GIVEN);
    page.queue.push(pending().answer);
    await page.endGrant();
    const shown = page.panel();
    page.queue.push(json(detail()));
    await page.click("Recarregar o atendimento");

    expect(page.panel()).not.toBe(shown);
    expect(page.writes("DELETE")).toHaveLength(1);
    expect(page.said()).not.toContain(GIVEN);
  });

  it("leaves the screen as soon as an end is sent", async () => {
    const page = await saidThenReadFailed(granted());
    expect(page.said()).toContain(GIVEN);
    page.queue.push(pending().answer);
    await page.endGrant();

    expect(page.said()).toContain(SENDING_END);
    expect(page.said()).not.toContain(GIVEN);
  });
});

/** An end sent on a panel that was replaced, and a second one under review on the panel on screen. */
async function reviewingSecondEnd(otherSecond = false) {
  const first = pending();
  const second = pending();
  const page = await open([
    reportOf(GRANT, OTHER_GRANT),
    first.answer,
    unavailable(),
    json(detail()),
    reportOf(GRANT, OTHER_GRANT),
  ]);
  await page.click(READ);
  await page.click(END);
  await page.click(CONFIRM_END);
  await page.readCaseAgain();
  await page.click(READ);
  await page.click(END, otherSecond);
  return { ...page, first, second };
}

/** Both ends sent and unanswered. */
async function endedTwice(otherSecond = false) {
  const page = await reviewingSecondEnd(otherSecond);
  page.queue.push(page.second.answer);
  await page.click(CONFIRM_END);
  expect(page.writes("DELETE")).toHaveLength(2);
  return page;
}

const NOTHING_LEFT = [
  ["revoked: false", () => ended(false)],
  ["not found", () => json({ error: "not_found" }, 404)],
] as const;

describe("two ends of the same grant in flight", () => {
  for (const [name, nothing] of NOTHING_LEFT) {
    it(`keeps the success when the second end answers ${name}`, async () => {
      const page = await endedTwice();
      page.queue.push(reportOf(OTHER_GRANT));
      await page.first.release(ended());
      expect(page.said()).toContain(ENDED);
      page.queue.push(reportOf(OTHER_GRANT));
      await page.second.release(nothing());

      expect(page.said()).toContain(ENDED);
      expect(page.said()).not.toContain(NOTHING_ENDED);
      expect(page.said()).not.toContain(SENDING_END);
      expect(buttons(page.panel(), CONFIRM_END)).toHaveLength(0);
      expect(buttons(page.panel(), GIVE)).toHaveLength(1);
      expect(page.document.activeElement?.textContent).toBe(ENDED);
    });

    it(`does not deny the success of this panel when the older end answers ${name}`, async () => {
      const page = await endedTwice();
      page.queue.push(reportOf(OTHER_GRANT));
      await page.second.release(ended());
      expect(page.said()).toContain(ENDED);
      await page.first.release(nothing());

      expect(page.said()).toContain(ENDED);
      expect(page.said().split(ENDED)).toHaveLength(2);
      expect(page.said()).not.toContain(NOTHING_ENDED);
    });
  }

  it("keeps the line about the missing record of the success", async () => {
    const page = await endedTwice();
    page.queue.push(reportOf(OTHER_GRANT));
    await page.first.release(ended(true, false));
    page.queue.push(reportOf(OTHER_GRANT));
    await page.second.release(ended(false));

    expect(page.said()).toContain(OUTCOME_NOT_RECORDED);
    expect(page.said()).not.toContain(NOTHING_ENDED);
  });

  it("says the success again when the second end was sent after it", async () => {
    const page = await reviewingSecondEnd();
    page.queue.push(reportOf(OTHER_GRANT));
    await page.first.release(ended());
    page.queue.push(page.second.answer);
    await page.click(CONFIRM_END);
    // the send takes the late line away: only the answer can bring the success back
    expect(page.said()).not.toContain(ENDED);
    page.queue.push(reportOf(OTHER_GRANT));
    await page.second.release(ended(false));

    expect(page.said()).toContain(ENDED);
    expect(page.said()).not.toContain(NOTHING_ENDED);
  });

  it("says that nothing was ended when no end of this screen succeeded", async () => {
    const page = await endedTwice();
    page.queue.push(reportOf(OTHER_GRANT));
    await page.second.release(ended(false));
    // said by the panel that sent, before the older answer arrives
    expect(page.said()).toContain(NOTHING_ENDED);
    page.queue.push(reportOf(OTHER_GRANT));
    await page.first.release(ended(false));

    expect(page.said()).toContain(NOTHING_ENDED);
  });

  it("says that nothing was ended of a grant other than the one that was ended", async () => {
    const page = await endedTwice(true);
    page.queue.push(reportOf(OTHER_GRANT));
    await page.first.release(ended());
    page.queue.push(reportOf());
    await page.second.release(ended(false));

    expect(page.said()).toContain(NOTHING_ENDED);
  });
});
