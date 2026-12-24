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
 * Reading the case again remakes the panel while the older one may still wait for its answer. Its success must not
 * drop the ID that a newer send of the same content went with: left without a certain answer, the newer one is
 * repeated under that ID.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const GIVE = "Dar uma liberação temporária";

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
const granted = (created = true) =>
  json({ created, id: GRANT, outcomeRecorded: true });
const report = (grants: unknown[] = []) =>
  json({ ...diagnostics({ id: STORE }), grants });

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
  const send = async () => {
    const key = byId(page.root, "concessao-chave");
    key.value = "variants.active.max";
    key.dispatch("change");
    byId(page.root, "concessao-valor").value = "2000";
    byId(page.root, "concessao-horas").value = "48";
    byId(page.root, "concessao-motivo").value = "Compensação pela queda";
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
  const ids = () =>
    page.calls
      .filter(
        (call) =>
          call.init.method === "POST" &&
          call.path.endsWith("/entitlement-grants")
      )
      .map(
        (call) =>
          (JSON.parse(String(call.init.body)) as { commandId: string })
            .commandId
      );
  return { ...page, click, ids, readCaseAgain, send };
}

/** One content sent by a panel, then sent again by the panel that replaced it, both still unanswered. */
async function sentTwice() {
  const older = pending();
  const newer = pending();
  const page = await open([
    older.answer,
    unavailable(),
    json(detail()),
    newer.answer,
  ]);
  await page.click(GIVE);
  await page.send();
  await page.readCaseAgain();
  await page.click(GIVE);
  await page.send();
  return { ...page, newer, older };
}

describe("a late success of an older panel, with the same content sent again", () => {
  for (const order of [
    "before the newer send fails",
    "after the newer send failed",
  ] as const) {
    it(`keeps the ID for the repeat when it arrives ${order}`, async () => {
      const page = await sentTwice();
      // the report() is the older panel's read of the grants after its success
      page.queue.push(report());
      if (order === "before the newer send fails") {
        await page.older.release(granted());
        await page.newer.release(unavailable());
      } else {
        // answers are taken from the queue as the page asks: the failed send asks for nothing else
        await page.newer.release(unavailable());
        await page.older.release(granted());
      }
      page.queue.push(granted(false), report(), granted(), report());
      await page.click("Voltar ao formulário");
      await page.send();
      await page.click(GIVE);
      await page.send();

      const [first, resent, repeated, intended] = page.ids();
      expect(page.ids()).toHaveLength(4);
      expect(resent).toBe(first);
      expect(repeated).toBe(first);
      // the repeat succeeded for certain, so the next equal grant is another one
      expect(intended).not.toBe(first);
    });
  }
});

describe("ending answered with nothing revoked", () => {
  it("forgets the ID of that grant, even if the list cannot be read after", async () => {
    const page = await open([unavailable()]);
    await page.click(GIVE);
    await page.send();
    const [first] = page.ids();
    page.queue.push(
      report([
        {
          expiresAt: "2026-11-02T15:00:00.000Z",
          flagValue: null,
          id: first,
          key: "variants.active.max",
          limitValue: 2000,
          revokedAt: null,
          startsAt: "2026-10-28T12:00:00.000Z",
        },
      ]),
      json({ outcomeRecorded: true, revoked: false }),
      unavailable(),
      granted(),
      report()
    );
    await page.click("Reler as liberações temporárias");
    await page.click("Encerrar liberação temporária");
    await page.click("Confirmar encerramento da liberação temporária");
    await page.click(GIVE);
    await page.send();

    const [, second] = page.ids();
    expect(page.ids()).toHaveLength(2);
    expect(second).not.toBe(first);
  });
});
