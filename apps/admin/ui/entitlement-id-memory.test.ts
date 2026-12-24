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
 * The command IDs sent without a certain answer last as long as the case screen: cancelling, opening a new form and
 * reading the case again keep them, since the grant may have been written. A certain success forgets that content only.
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
const unknownRefusal = () => json({ error: "case_not_open" }, 400);
const granted = (created = true) =>
  json({ created, id: GRANT, outcomeRecorded: true });
const report = (grants: unknown[] = []) =>
  json({ ...diagnostics({ id: STORE }), grants });
const listedGrant = (id: string, revokedAt: string | null = null) => ({
  expiresAt: "2026-11-02T15:00:00.000Z",
  flagValue: null,
  id,
  key: "variants.active.max",
  limitValue: 2000,
  revokedAt,
  startsAt: "2026-10-28T12:00:00.000Z",
});
const ended = () => json({ outcomeRecorded: true, revoked: true });
const SEE_AGAIN = "Reler as liberações temporárias";
const END = "Encerrar liberação temporária";
const CONFIRM_END = "Confirmar encerramento da liberação temporária";

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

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
  const send = async (value: string) => {
    const key = byId(page.root, "concessao-chave");
    key.value = "variants.active.max";
    key.dispatch("change");
    byId(page.root, "concessao-valor").value = value;
    byId(page.root, "concessao-horas").value = "48";
    byId(page.root, "concessao-motivo").value = "Compensação pela queda";
    await click("Revisar a liberação temporária");
    await click("Confirmar liberação temporária");
  };
  const cancel = async () => {
    await click("Voltar ao formulário");
    await click("Cancelar");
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
  /** The report listing the grant written under the first ID the page sent. */
  const listsFirst =
    (revokedAt: string | null = null): Answer =>
    () =>
      Promise.resolve(report([listedGrant(ids()[0] ?? "", revokedAt)]));
  return { ...page, cancel, click, ids, listsFirst, send };
}

describe("the command ID of a grant sent without a certain answer", () => {
  it("stays after Cancelar and a new form", async () => {
    const page = await open([unavailable(), granted(false), report()]);
    await page.click(GIVE);
    await page.send(A);
    await page.cancel();
    await page.click(GIVE);
    await page.send(A);

    const [first, second] = page.ids();
    expect(page.ids()).toHaveLength(2);
    expect(second).toBe(first);
  });

  it("stays when the opening button is used without cancelling, with the grant listed in force", async () => {
    const page = await open([]);
    page.queue.push(unavailable(), page.listsFirst(), granted(false), report());
    await page.click(GIVE);
    await page.send(A);
    await page.click(SEE_AGAIN);
    await page.click(END);
    await page.click("Voltar");
    await page.click(GIVE);
    await page.send(A);

    const [first, second] = page.ids();
    expect(page.ids()).toHaveLength(2);
    expect(second).toBe(first);
  });

  it("stays after the case is read again on the same screen", async () => {
    const page = await open([
      unavailable(),
      unknownRefusal(),
      json(detail()),
      granted(false),
      report(),
    ]);
    await page.click(GIVE);
    await page.send(A);
    await page.click("Voltar ao formulário");
    await page.send(B);
    await page.click("Recarregar o atendimento");
    await page.click(GIVE);
    await page.send(A);

    const [a, , aAgain] = page.ids();
    expect(page.ids()).toHaveLength(3);
    expect(aAgain).toBe(a);
  });

  it("stays after another content succeeded", async () => {
    const page = await open([
      unavailable(),
      granted(),
      report(),
      granted(false),
      report(),
    ]);
    await page.click(GIVE);
    await page.send(A);
    await page.click("Voltar ao formulário");
    await page.send(B);
    await page.click(GIVE);
    await page.send(A);

    const [a, b, aAgain] = page.ids();
    expect(page.ids()).toHaveLength(3);
    expect(b).not.toBe(a);
    expect(aAgain).toBe(a);
  });

  it("is never the ID of a different content", async () => {
    const page = await open([unavailable(), unavailable()]);
    await page.click(GIVE);
    await page.send(A);
    await page.cancel();
    await page.click(GIVE);
    await page.send(B);

    const [a, b] = page.ids();
    expect(page.ids()).toHaveLength(2);
    expect(b).not.toBe(a);
  });
});

describe("a content that succeeded", () => {
  for (const [name, created] of [
    ["was given", true],
    ["had already been given", false],
  ] as const) {
    it(`goes with a new ID the next time, once the server said it ${name}`, async () => {
      const page = await open([
        unavailable(),
        granted(created),
        report(),
        granted(),
        report(),
      ]);
      await page.click(GIVE);
      await page.send(A);
      await page.cancel();
      await page.click(GIVE);
      await page.send(A);
      await page.click(GIVE);
      await page.send(A);

      const [first, second, third] = page.ids();
      expect(page.ids()).toHaveLength(3);
      expect(second).toBe(first);
      expect(third).not.toBe(first);
    });
  }
});

describe("a grant known to have been ended", () => {
  it("frees its content when this screen ends it, even if the list cannot be read after", async () => {
    const page = await open([]);
    page.queue.push(
      unavailable(),
      page.listsFirst(),
      ended(),
      unavailable(),
      granted(),
      report()
    );
    await page.click(GIVE);
    await page.send(A);
    await page.click(SEE_AGAIN);
    await page.click(END);
    await page.click(CONFIRM_END);
    await page.click(GIVE);
    await page.send(A);

    const [first, second] = page.ids();
    expect(page.ids()).toHaveLength(2);
    expect(second).not.toBe(first);
  });

  it("frees its content when the list read shows it ended", async () => {
    const page = await open([]);
    page.queue.push(
      unavailable(),
      page.listsFirst("2026-10-28T15:06:00.000Z"),
      granted(),
      report()
    );
    await page.click(GIVE);
    await page.send(A);
    await page.click(SEE_AGAIN);
    await page.click("Voltar ao formulário");
    await page.send(A);

    const [first, second] = page.ids();
    expect(page.ids()).toHaveLength(2);
    expect(second).not.toBe(first);
  });
});

describe("a success that arrives after the case was read again", () => {
  it("does not drop the ID a newer send of the same content went with", async () => {
    const older = pending();
    const page = await open([
      older.answer,
      unavailable(),
      json(detail()),
      granted(false),
      report(),
      unavailable(),
      report(),
      granted(false),
      report(),
    ]);
    await page.click(GIVE);
    await page.send(A);
    await page.click("Fechar atendimento");
    await page.click("Revisar o fechamento");
    await page.click("Confirmar o fechamento do atendimento");
    await page.click("Recarregar o atendimento");
    await page.click(GIVE);
    await page.send(A);
    await page.click(GIVE);
    await page.send(A);
    older.release(granted());
    await flush();
    await page.click("Voltar ao formulário");
    await page.send(A);

    const [first, resent, intended, repeated] = page.ids();
    expect(page.ids()).toHaveLength(4);
    expect(resent).toBe(first);
    expect(intended).not.toBe(first);
    expect(repeated).toBe(intended);
  });
});

describe("a new form after a grant left without a certain answer", () => {
  it("shows its fields empty", async () => {
    const page = await open([unavailable()]);
    await page.click(GIVE);
    await page.send(A);
    await page.cancel();
    await page.click(GIVE);

    for (const field of ["chave", "horas", "motivo"]) {
      expect(byId(page.root, `concessao-${field}`).value).toBe("");
    }
    expect(byId(page.root, "concessao-valor").value).toBe("");
  });
});
