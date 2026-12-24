import { describe, expect, it } from "vitest";
import { buttons, byId } from "./test-dom";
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

/**
 * The command ID follows what was sent, not what was reviewed: a content already sent from the form goes again under
 * the ID it went with, whatever was reviewed or sent in between, since its answer may have been lost after the write.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";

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
const refused = () => json({ error: "invalid_value" }, 400);
const granted = () =>
  json({ created: false, id: GRANT, outcomeRecorded: true });
const report = () => json({ ...diagnostics({ id: STORE }), grants: [] });

const A = "2000";
const B = "3000";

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
  const review = async (value: string) => {
    const key = byId(page.root, "concessao-chave");
    key.value = "variants.active.max";
    key.dispatch("change");
    byId(page.root, "concessao-valor").value = value;
    byId(page.root, "concessao-horas").value = "48";
    byId(page.root, "concessao-motivo").value = "Compensação pela queda";
    await click("Revisar a liberação temporária");
  };
  const confirm = () => click("Confirmar liberação temporária");
  const start = () => click("Dar uma liberação temporária");
  const sent = () =>
    page.calls
      .filter((call) => call.init.method === "POST")
      .map(
        (call) =>
          JSON.parse(String(call.init.body)) as {
            commandId: string;
            value: number;
          }
      );
  return { ...page, click, confirm, review, sent, start };
}

describe("the command ID of a content already sent from the form", () => {
  it("stays after another content was reviewed and left unsent", async () => {
    const page = await open([unavailable(), granted(), report()]);
    await page.start();
    await page.review(A);
    await page.confirm();
    await page.click("Voltar ao formulário");
    await page.review(B);
    await page.click("Voltar");
    await page.review(A);
    await page.confirm();

    const [first, second] = page.sent();
    expect(page.sent()).toHaveLength(2);
    expect(second).toEqual(first);
  });

  it("is each content's own after both were sent without a certain answer", async () => {
    const page = await open([
      unavailable(),
      unavailable(),
      unavailable(),
      unavailable(),
    ]);
    await page.start();
    const sendUnanswered = async (value: string) => {
      await page.review(value);
      await page.confirm();
      await page.click("Voltar ao formulário");
    };
    await sendUnanswered(A);
    await sendUnanswered(B);
    await sendUnanswered(A);
    await sendUnanswered(B);

    const [a, b, aAgain, bAgain] = page.sent();
    expect(page.sent()).toHaveLength(4);
    expect(b?.commandId).not.toBe(a?.commandId);
    expect(aAgain).toEqual(a);
    expect(bAgain).toEqual(b);
  });

  it("stays after the server refused another content", async () => {
    const page = await open([unavailable(), refused(), granted(), report()]);
    await page.start();
    await page.review(A);
    await page.confirm();
    await page.click("Voltar ao formulário");
    await page.review(B);
    await page.confirm();
    await page.review(A);
    await page.confirm();

    const [a, b, aAgain] = page.sent();
    expect(page.sent()).toHaveLength(3);
    expect(b?.commandId).not.toBe(a?.commandId);
    expect(aAgain).toEqual(a);
  });
});
