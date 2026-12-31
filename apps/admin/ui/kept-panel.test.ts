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

/**
 * A panel kept after a confirmed close hides the sentences it no longer says. The focus on one of them, inside the same
 * box as the sentence that stays, goes to the one that stays.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const GIVEN =
  "Liberação temporária dada às 12:07. A data em que acaba é a da lista.";
const FORBIDDEN = "Sem permissão para isto.";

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
const forbidden = () => json({ error: "forbidden" }, 403);
const granted = () => json({ created: true, id: GRANT, outcomeRecorded: true });
const closed = () => json({ changed: true, id: CASE, status: "closed" });
const report = () => json(diagnostics({ id: STORE }));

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

/** Two grants sent by panels since replaced, both unanswered. */
async function twoUnanswered() {
  const first = pending();
  const second = pending();
  const page = await mount(
    [
      json(detail()),
      first.answer,
      unavailable(),
      json(detail()),
      second.answer,
      unavailable(),
      json(detail()),
    ],
    json(OWNER),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );
  const click = async (text: string) => {
    const [target] = buttons(page.root, text);
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    target.focus();
    target.click();
    await flush();
  };
  const give = async (hours: string) => {
    await click("Dar uma liberação temporária");
    const key = byId(page.root, "concessao-chave");
    key.value = "variants.active.max";
    key.dispatch("change");
    byId(page.root, "concessao-valor").value = "2000";
    byId(page.root, "concessao-horas").value = hours;
    byId(page.root, "concessao-motivo").value = "Compensação pela queda";
    await click("Revisar a liberação temporária");
    await click("Confirmar liberação temporária");
  };
  const close = async () => {
    await click("Fechar atendimento");
    await click("Revisar o fechamento");
    await click("Confirmar o fechamento do atendimento");
  };
  // a close with no certain answer offers the reread that remakes the panel
  const giveAndReplace = async (hours: string) => {
    await give(hours);
    await close();
    await click("Recarregar o atendimento");
  };
  await giveAndReplace("48");
  await giveAndReplace("24");
  const panel = () => {
    const found = allElements(page.root).find(
      (element) => element.getAttribute("aria-labelledby") === "plano-titulo"
    );
    if (found === undefined) {
      throw new Error("no panel");
    }
    return found;
  };
  return { ...page, close, first, panel, second };
}

describe("painel mantido depois do fechamento", () => {
  it("o foco na frase dita antes do fechamento, que saiu, vai para a frase que ficou", async () => {
    const page = await twoUnanswered();
    page.queue.push(report());
    await page.first.release(granted());
    page.queue.push(closed(), unavailable());
    await page.close();
    const [said] = allElements(page.panel()).filter(
      (element) =>
        element.getAttribute("role") === "status" &&
        element.textContent === GIVEN
    );
    said?.focus();
    expect(page.document.activeElement?.textContent).toBe(GIVEN);

    await page.second.release(forbidden());

    expect(visibleText(page.panel())).not.toContain(GIVEN);
    expect(page.document.activeElement?.textContent).toBe(FORBIDDEN);
    expect(page.document.activeElement?.getAttribute("role")).toBe("alert");
  });
});
