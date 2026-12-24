import { describe, expect, it } from "vitest";
import { allElements, buttons, byId, visibleText } from "./test-dom";
import {
  type Answer,
  alertOf,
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
  GRANT_REPEATED,
  GRANT_UNKNOWN,
  NO_GRANTS,
  NOTHING_ENDED,
  OUTCOME_NOT_RECORDED,
} from "./views/entitlements";

/**
 * Reading the case again remakes the panel while a command of the older one may still wait for its answer. The panel on
 * screen says how it ended, without taking the focus or erasing what is being typed.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const OTHER_GRANT = "0199c0c0-0000-7000-8000-0000000000a2";
const GIVE = "Dar uma liberação temporária";
const END = "Encerrar liberação temporária";
const CONFIRM_END = "Confirmar encerramento da liberação temporária";
const GIVEN =
  "Liberação temporária dada às 12:07. A data em que acaba é a da lista.";
const ENDED = "Liberação temporária encerrada às 12:07.";

const detail = (status: "closed" | "open" = "open"): SupportCaseDetail => ({
  audit: [],
  case: {
    closedAt: status === "closed" ? "2026-10-28T15:00:00.000Z" : null,
    context: null,
    id: CASE,
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    openedBy: OWNER.principal.id,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu mais variantes por uma semana",
    resolution: null,
    status,
  },
  grants: [],
});

const unavailable = () => json({ error: "unavailable" }, 503);
const granted = (created = true, outcomeRecorded = true) =>
  json({ created, id: GRANT, outcomeRecorded });
const ended = (revoked = true) => json({ outcomeRecorded: true, revoked });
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
const report = () => reportOf(GRANT);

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
  const click = async (text: string) => {
    const [target] = buttons(page.root, text);
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    target.click();
    await flush();
  };
  const fill = (reason = "Compensação pela queda") => {
    const key = byId(page.root, "concessao-chave");
    key.value = "variants.active.max";
    key.dispatch("change");
    byId(page.root, "concessao-valor").value = "2000";
    byId(page.root, "concessao-horas").value = "48";
    byId(page.root, "concessao-motivo").value = reason;
  };
  const send = async () => {
    fill();
    await click("Revisar a liberação temporária");
    await click("Confirmar liberação temporária");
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
  const reads = () =>
    page.calls.filter((call) => call.path.endsWith("/diagnostics")).length;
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
    fill,
    panel,
    readCaseAgain,
    reads,
    said,
    send,
    writes,
  };
}

/** A grant sent, still unanswered, and its panel replaced by a reread of the case. */
async function sentAndReplaced() {
  const sent = pending();
  const page = await open([sent.answer, unavailable(), json(detail())]);
  await page.click(GIVE);
  await page.send();
  await page.readCaseAgain();
  return { ...page, sent };
}

describe("a grant answered after its panel was replaced", () => {
  it("says the success on the panel on screen and reads the list again, with one request", async () => {
    const page = await sentAndReplaced();
    page.queue.push(report());
    await page.sent.release(granted());

    expect(page.said()).toContain(GIVEN);
    expect(page.said()).toContain("Liberações temporárias lidas às 12:07: 1");
    expect(page.writes("POST")).toHaveLength(1);
    expect(page.reads()).toBe(1);
  });

  it("keeps the focus and the form being filled", async () => {
    const page = await sentAndReplaced();
    await page.click(GIVE);
    page.fill("Outro motivo, ainda sendo escrito");
    const reason = byId(page.root, "concessao-motivo");
    reason.focus();
    page.queue.push(report());
    await page.sent.release(granted());

    expect(page.said()).toContain(GIVEN);
    expect(byId(page.root, "concessao-motivo")).toBe(reason);
    expect(reason.value).toBe("Outro motivo, ainda sendo escrito");
    expect(page.document.activeElement).toBe(reason);
  });

  for (const [name, response, text] of [
    ["no certain answer", unavailable(), GRANT_UNKNOWN],
    ["an answer it cannot read", json({}), GRANT_UNKNOWN],
    [
      "a refusal of what was sent",
      json({ error: "invalid_value" }, 400),
      "O valor não foi aceito para este recurso ou limite. Nada foi dado.",
    ],
    [
      "a refusal of the operator",
      json({ error: "forbidden" }, 403),
      "Sem permissão para isto.",
    ],
    ["a repeated request", granted(false), GRANT_REPEATED],
    [
      "a success without its record",
      granted(true, false),
      OUTCOME_NOT_RECORDED,
    ],
  ] as const) {
    it(`says ${name} without taking the focus`, async () => {
      const page = await sentAndReplaced();
      await page.click(GIVE);
      const key = byId(page.root, "concessao-chave");
      key.focus();
      page.queue.push(report());
      await page.sent.release(response);

      expect(page.said()).toContain(text);
      expect(byId(page.root, "concessao-chave")).toBe(key);
      expect(page.document.activeElement).toBe(key);
    });
  }

  for (const [where, id] of [
    ["field", "concessao-motivo"],
    ["heading", "concessao-formulario"],
  ] as const) {
    it(`keeps the focus on the ${where} when the read that follows fails`, async () => {
      const page = await sentAndReplaced();
      await page.click(GIVE);
      const focused = byId(page.root, id);
      focused.focus();
      page.queue.push(unavailable());
      await page.sent.release(granted());

      expect(page.reads()).toBe(1);
      expect(page.said()).toContain(
        "Liberações temporárias em vigor: não lidas."
      );
      expect(page.document.activeElement).toBe(focused);
    });
  }

  it("does not deny with an older refusal a newer send still unanswered", async () => {
    const page = await sentAndReplaced();
    page.queue.push(pending().answer);
    await page.click(GIVE);
    await page.send();
    await page.sent.release(json({ error: "invalid_value" }, 400));

    expect(page.said()).not.toContain("Nada foi dado.");
  });

  it("shows a problem as an alert", async () => {
    const page = await sentAndReplaced();
    await page.sent.release(unavailable());

    expect(alertOf(page.panel())?.textContent).toBe(GRANT_UNKNOWN);
  });

  it("takes the earlier line away when this panel sends", async () => {
    const page = await sentAndReplaced();
    await page.sent.release(unavailable());
    const next = pending();
    page.queue.push(next.answer);
    await page.click(GIVE);
    await page.send();

    expect(page.said()).not.toContain(GRANT_UNKNOWN);
  });

  it("does not call unanswered a content that a later send already gave", async () => {
    const page = await sentAndReplaced();
    page.queue.push(granted(), report());
    await page.click(GIVE);
    await page.send();
    await page.sent.release(unavailable());

    expect(page.said()).not.toContain(GRANT_UNKNOWN);
    expect(page.said()).toContain(GIVEN);
  });

  it("drops the unanswered line once the same content is given here", async () => {
    const page = await sentAndReplaced();
    const next = pending();
    page.queue.push(next.answer);
    await page.click(GIVE);
    await page.send();
    await page.sent.release(unavailable());
    expect(page.said()).toContain(GRANT_UNKNOWN);
    page.queue.push(report());
    await next.release(granted());

    expect(page.said()).not.toContain(GRANT_UNKNOWN);
    expect(page.said()).toContain(GIVEN);
  });
});

describe("a grant answered while the case is being read again", () => {
  for (const [name, response, text] of [
    ["the success", granted(), GIVEN],
    ["no certain answer", unavailable(), GRANT_UNKNOWN],
  ] as const) {
    it(`says ${name} on the panel the read draws`, async () => {
      const sent = pending();
      const reread = pending();
      const page = await open([sent.answer, unavailable(), reread.answer]);
      await page.click(GIVE);
      await page.send();
      await page.readCaseAgain();
      // the older panel reads the list after a success, and so does the one drawn next
      page.queue.push(report(), report());
      await sent.release(response);
      const older = page.panel();
      await reread.release(json(detail()));

      expect(page.panel()).not.toBe(older);
      expect(page.said()).toContain(text);
      expect(page.writes("POST")).toHaveLength(1);
    });
  }

  it("says it on the panel drawn when a second read overtakes the first", async () => {
    const sent = pending();
    const page = await open([sent.answer, unavailable(), pending().answer]);
    await page.click(GIVE);
    await page.send();
    await page.readCaseAgain();
    page.queue.push(report());
    await sent.release(granted());
    page.queue.push(json(detail()), report());
    await page.click("Recarregar o atendimento");

    expect(page.said()).toContain(GIVEN);
    expect(page.reads()).toBe(2);
  });

  it("does not say again an answer already seen before the read", async () => {
    const page = await open([granted(), report()]);
    await page.click(GIVE);
    await page.send();
    page.queue.push(unavailable(), json(detail()));
    await page.readCaseAgain();

    expect(page.said()).not.toContain(GIVEN);
  });

  it("says nothing when the case read is closed", async () => {
    const sent = pending();
    const page = await open([
      sent.answer,
      unavailable(),
      json(detail("closed")),
    ]);
    await page.click(GIVE);
    await page.send();
    await page.readCaseAgain();
    page.queue.push(report());
    await sent.release(granted());

    expect(visibleText(page.root)).not.toContain(GIVEN);
  });
});

/** An end sent, still unanswered, and its panel replaced by a reread of the case. */
async function endedAndReplaced() {
  const sent = pending();
  const page = await open([
    report(),
    sent.answer,
    unavailable(),
    json(detail()),
  ]);
  await page.click("Ver liberações temporárias em vigor");
  await page.click(END);
  await page.click(CONFIRM_END);
  await page.readCaseAgain();
  return { ...page, sent };
}

describe("an end answered after its panel was replaced", () => {
  for (const [name, response, text, reads] of [
    ["the success", ended(), ENDED, 2],
    ["that nothing was ended", ended(false), NOTHING_ENDED, 2],
    [
      "that the grant is not there",
      json({ error: "not_found" }, 404),
      NOTHING_ENDED,
      2,
    ],
    ["no certain answer", unavailable(), END_UNKNOWN, 1],
    [
      "a refusal",
      json({ error: "forbidden" }, 403),
      "Sem permissão para isto.",
      1,
    ],
  ] as const) {
    it(`says ${name} on the panel on screen`, async () => {
      const page = await endedAndReplaced();
      await page.click(GIVE);
      page.fill();
      const reason = byId(page.root, "concessao-motivo");
      reason.focus();
      page.queue.push(report());
      await page.sent.release(response);

      expect(page.said()).toContain(text);
      expect(page.reads()).toBe(reads);
      expect(page.writes("DELETE")).toHaveLength(1);
      expect(byId(page.root, "concessao-motivo")).toBe(reason);
      expect(page.document.activeElement).toBe(reason);
    });
  }

  it("keeps the focus on the same grant's button when the list is read again", async () => {
    const page = await sentAndReplaced();
    page.queue.push(report());
    await page.click("Ver liberações temporárias em vigor");
    const [before] = buttons(page.root, END);
    before?.focus();
    page.queue.push(report());
    await page.sent.release(granted());
    const [after] = buttons(page.root, END);

    expect(after).not.toBe(before);
    expect(page.document.activeElement).toBe(after);
  });

  for (const [name, answer, shown] of [
    ["the read fails", unavailable(), "em vigor: não lidas."],
    ["no grant is left in force", reportOf(), NO_GRANTS],
    ["only another grant is left in force", reportOf(OTHER_GRANT), ": 1 em"],
  ] as const) {
    it(`moves the focus from a button that is gone to the read control when ${name}`, async () => {
      const page = await endedAndReplaced();
      page.queue.push(reportOf(GRANT, OTHER_GRANT));
      await page.click("Ver liberações temporárias em vigor");
      const [own] = buttons(page.root, END);
      own?.focus();
      expect(page.document.activeElement).toBe(own);
      page.queue.push(answer);
      await page.sent.release(ended());

      expect(page.said()).toContain(shown);
      expect(buttons(page.root, END)).not.toContain(own);
      const [control] = buttons(page.root, "Atualizar liberações temporárias");
      expect(control).toBeDefined();
      expect(page.document.activeElement).toBe(control);
    });
  }

  it("moves the focus to the read control before hiding the failed read's alert that holds it", async () => {
    const page = await endedAndReplaced();
    page.queue.push(unavailable());
    await page.click("Ver liberações temporárias em vigor");
    const failed = alertOf(page.panel());
    expect(failed).not.toBeNull();
    expect(page.document.activeElement).toBe(failed);
    page.queue.push(report());
    await page.sent.release(ended());

    expect(alertOf(page.panel())).not.toBe(failed);
    const [control] = buttons(page.root, "Atualizar liberações temporárias");
    expect(control).toBeDefined();
    expect(page.document.activeElement).toBe(control);
  });
});
