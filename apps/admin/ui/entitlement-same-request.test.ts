import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  type Call,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";

/**
 * A temporary entitlement at its edges: when the same command ID may go again, what the form takes with spaces
 * around it, and what stays on the screen after a newer read or a new attempt.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const SEE = "Ver liberações temporárias em vigor";
const UPDATE = "Atualizar liberações temporárias";
const GIVE = "Dar uma liberação temporária";
const REVIEW = "Revisar a liberação temporária";
const CONFIRM = "Confirmar liberação temporária";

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

const inForce = (id: string, limitValue = 2000) => ({
  expiresAt: "2026-11-02T15:00:00.000Z",
  flagValue: null,
  id,
  key: "variants.active.max",
  limitValue,
  revokedAt: null,
  startsAt: "2026-10-28T12:00:00.000Z",
});

const report = (grants: unknown[]) =>
  json({ ...diagnostics({ id: STORE }), grants });

const granted = () =>
  json({ created: true, id: GRANT, outcomeRecorded: true }, 201);

const unavailable = () => json({ error: "unavailable" }, 503);

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

interface Typed {
  hours?: string;
  key?: string;
  reason?: string;
  value?: string;
}

async function open(answers: Answer[]) {
  const mounted = await mount(
    [json(detail()), ...answers],
    json(OWNER),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );
  const click = async (text: string) => {
    const [target] = buttons(mounted.root, text);
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    target.click();
    await flush();
  };
  const fill = async (typed: Typed = {}) => {
    const key = byId(mounted.root, "concessao-chave");
    key.value = typed.key ?? "variants.active.max";
    key.dispatch("change");
    byId(mounted.root, "concessao-valor").value = typed.value ?? "2000";
    byId(mounted.root, "concessao-horas").value = typed.hours ?? "48";
    byId(mounted.root, "concessao-motivo").value =
      typed.reason ?? "Compensação pela queda";
    await click(REVIEW);
  };
  const sent = () =>
    mounted.calls
      .filter((call: Call) => call.init.method === "POST")
      .map(
        (call) => JSON.parse(String(call.init.body)) as Record<string, unknown>
      );
  const shown = () => visibleText(mounted.root);
  const panel = () =>
    allElements(mounted.root).find(
      (element) => element.getAttribute("aria-labelledby") === "plano-titulo"
    ) as FakeElement;
  return { ...mounted, click, fill, panel, sent, shown };
}

describe("the command ID of a grant that may have been made", () => {
  for (const [field, changed] of [
    ["key", { key: "images.active.max" }],
    ["value", { value: "3000" }],
    ["reason", { reason: "Outro motivo" }],
  ] as const) {
    it(`is a new one when only the ${field} changes`, async () => {
      const page = await open([unavailable(), granted(), report([])]);
      await page.click(GIVE);
      await page.fill();
      await page.click(CONFIRM);
      await page.click("Voltar ao formulário");
      await page.fill(changed);
      await page.click(CONFIRM);

      const [first, second] = page.sent();
      expect(page.sent()).toHaveLength(2);
      expect(second?.commandId).not.toBe(first?.commandId);
    });
  }
});

describe("spaces around what was typed", () => {
  it("are not part of the hours nor of the value", async () => {
    const page = await open([granted(), report([])]);
    await page.click(GIVE);
    await page.fill({ hours: " 48 ", value: " 2000 " });
    await page.click(CONFIRM);

    expect(page.sent()[0]).toMatchObject({ hours: 48, value: 2000 });
  });
});

describe("what was said before", () => {
  it("leaves when a new grant is started", async () => {
    const page = await open([granted(), report([])]);
    await page.click(GIVE);
    await page.fill();
    await page.click(CONFIRM);
    expect(page.shown()).toContain("Liberação temporária dada às");
    await page.click(GIVE);

    expect(page.shown()).not.toContain("Liberação temporária dada às");
  });

  it("no longer says the grant is being given once the server refused it", async () => {
    const page = await open([json({ error: "invalid_value" }, 400)]);
    await page.click(GIVE);
    await page.fill();
    await page.click(CONFIRM);

    expect(page.shown()).toContain("O valor não foi aceito");
    expect(page.shown()).not.toContain("Dando a liberação temporária");
  });
});

describe("the grants in force", () => {
  it("keeps the newer read when the older one answers after it", async () => {
    const older = pending();
    const page = await open([older.answer, report([inForce(GRANT, 3000)])]);
    await page.click(SEE);
    await page.click(SEE);
    older.release(report([]));
    await flush();

    expect(page.panel().textContent).toContain("3000");
    expect(page.shown()).toContain("1 em vigor");
  });

  it("drops the list read before when the new read fails", async () => {
    const page = await open([report([inForce(GRANT)]), unavailable()]);
    await page.click(SEE);
    await page.click(UPDATE);

    expect(page.shown()).toContain(
      "Liberações temporárias em vigor: não lidas."
    );
    expect(buttons(page.root, "Encerrar liberação temporária")).toHaveLength(0);
  });

  it("offers no ending for an ID that cannot go in the address", async () => {
    const page = await open([report([inForce("..")])]);
    await page.click(SEE);

    expect(page.shown()).toContain("Sem como encerrar por aqui");
    expect(buttons(page.root, "Encerrar liberação temporária")).toHaveLength(0);
  });
});
