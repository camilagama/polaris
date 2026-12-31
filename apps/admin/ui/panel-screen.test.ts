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

/**
 * The panel drawn by a later read of the case says the late answers on one line at a time: each sentence takes the one
 * before off the screen, and off the places the focus can be sent to.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const GIVE = "Dar uma liberação temporária";
const GIVEN =
  "Liberação temporária dada às 12:07. A data em que acaba é a da lista.";
const ENDED = "Liberação temporária encerrada às 12:07.";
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
const ended = (revoked: boolean) => json({ outcomeRecorded: true, revoked });
const listed = () =>
  json({
    ...diagnostics({ id: STORE }),
    grants: [
      {
        expiresAt: "2026-11-02T15:00:00.000Z",
        flagValue: null,
        id: GRANT,
        key: "variants.active.max",
        limitValue: 2000,
        revokedAt: null,
        startsAt: "2026-10-28T12:00:00.000Z",
      },
    ],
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
    await click(GIVE);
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
  /** A close with no certain answer offers the reread that remakes the panel. */
  const readCaseAgain = async () => {
    await close();
    await click("Recarregar o atendimento");
  };
  const panel = () => {
    const found = allElements(page.root).find(
      (element) => element.getAttribute("aria-labelledby") === "plano-titulo"
    );
    if (found === undefined) {
      throw new Error("no panel");
    }
    return found;
  };
  return { ...page, click, close, give, panel, readCaseAgain };
}

/** Two different grants, each sent by a panel that was then replaced, both unanswered. */
async function twoUnanswered() {
  const first = pending();
  const second = pending();
  const page = await open([
    first.answer,
    unavailable(),
    json(detail()),
    second.answer,
    unavailable(),
    json(detail()),
  ]);
  await page.give("48");
  await page.readCaseAgain();
  await page.give("24");
  await page.readCaseAgain();
  return { ...page, first, second };
}

describe("uma frase atrasada por vez no painel", () => {
  it("o sucesso que chega depois de uma recusa tira a recusa, sem deixar o aviso vazio", async () => {
    const page = await twoUnanswered();
    await page.first.release(forbidden());
    expect(alertOf(page.panel())?.textContent).toBe(FORBIDDEN);

    page.queue.push(report());
    await page.second.release(granted());

    expect(visibleText(page.panel())).toContain(GIVEN);
    expect(visibleText(page.panel())).not.toContain(FORBIDDEN);
    expect(alertOf(page.panel())).toBeUndefined();
  });

  it("a recusa que chega depois de um sucesso tira o sucesso", async () => {
    const page = await twoUnanswered();
    page.queue.push(report());
    await page.first.release(granted());
    expect(visibleText(page.panel())).toContain(GIVEN);

    await page.second.release(forbidden());

    expect(alertOf(page.panel())?.textContent).toBe(FORBIDDEN);
    expect(visibleText(page.panel())).not.toContain(GIVEN);
  });

  it("um novo envio tira a recusa atrasada, sem deixar o aviso vazio", async () => {
    const page = await twoUnanswered();
    await page.first.release(forbidden());
    expect(alertOf(page.panel())?.textContent).toBe(FORBIDDEN);

    page.queue.push(pending().answer);
    await page.give("12");

    expect(visibleText(page.panel())).not.toContain(FORBIDDEN);
    expect(alertOf(page.panel())).toBeUndefined();
  });
});

describe("depois do fechamento com releitura que falhou", () => {
  it("o foco em controle que saiu não vai para uma recusa já coberta por outra frase", async () => {
    const [lateEnd, grant, refusal, end] = [
      pending(),
      pending(),
      pending(),
      pending(),
    ];
    const replaced = [unavailable(), json(detail())];
    const page = await open([
      listed(),
      lateEnd.answer,
      ...replaced,
      grant.answer,
      ...replaced,
      refusal.answer,
      ...replaced,
      listed(),
      end.answer,
      ...replaced,
      closed(),
      unavailable(),
    ]);
    const endAndReplace = async () => {
      await page.click("Ver liberações temporárias em vigor");
      await page.click("Encerrar liberação temporária");
      await page.click("Confirmar encerramento da liberação temporária");
      await page.readCaseAgain();
    };
    const giveAndReplace = async (hours: string) => {
      await page.give(hours);
      await page.readCaseAgain();
    };
    await endAndReplace();
    await giveAndReplace("48");
    await giveAndReplace("24");
    await endAndReplace();
    await page.close();
    page.queue.push(report());
    await grant.release(granted());
    await refusal.release(forbidden());
    page.queue.push(report());
    await end.release(ended(true));
    const [control] = buttons(page.panel(), GIVE);
    control?.focus();

    // the same grant was already ended here: this answer says nothing, and the panel is trimmed
    await lateEnd.release(ended(false));

    expect(page.document.activeElement?.textContent).toBe(ENDED);
    expect(page.document.activeElement?.getAttribute("role")).toBe("status");
  });
});
