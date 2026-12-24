import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byTag,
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
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";
import { CLOSE_UNKNOWN, CLOSED_NOT_SHOWN } from "./views/case";

/** The access section of a support case when the operator closes that case (ADR 0072). */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NEXT = "0199e0e0-0000-7000-8000-0000000000b2";
const NOW = "2026-10-28T15:07:00.000Z";
const ENDS = "2026-10-28T16:07:00.000Z";
const IN_FORCE = "Acesso ativo até";
const FIRST = "M*** S***";
const SECOND = "S*** L***";

const detail: SupportCaseDetail = {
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
    reason: "Dono não acha um cliente",
    resolution: null,
    status: "open",
  },
  grants: [
    {
      active: true,
      expiresAt: ENDS,
      id: "0199d0d0-0000-7000-8000-0000000000a1",
      principalId: OWNER.principal.id,
      revokedAt: null,
      startsAt: NOW,
    },
  ],
};

const page = (name: string, next: string | null) =>
  json({
    customers: [
      {
        archived: false,
        email: "m***@e***.br",
        hasNotes: true,
        id: "0199c1c1-0000-7000-8000-000000000001",
        name,
        phone: "***",
      },
    ],
    next,
  });

const closed = (changed: boolean) =>
  json({ changed, id: CASE, status: "closed" });
const unreadable = () => json({ error: "unavailable" }, 503);

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

async function open(answers: Answer[]) {
  const mounted = await mount(
    [json(detail), ...answers],
    json({
      ...OWNER,
      capabilities: [
        "pii:reveal",
        "support_case:manage",
        "tenant_access:grant",
        "tenant_data:read",
      ],
    }),
    () => new Date(NOW),
    screenContext({ id: CASE, screen: "caso" })
  );
  const press = async (text: string) => {
    const [target] = buttons(mounted.root, text);
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    target.focus();
    target.click();
    await flush();
  };
  const close = async () => {
    await press("Fechar atendimento");
    await press("Revisar o fechamento");
    await press("Confirmar o fechamento do atendimento");
  };
  const section = () =>
    allElements(mounted.root).find(
      (element) => element.getAttribute("aria-labelledby") === "acesso-titulo"
    ) as FakeElement;
  const shown = () => visibleText(mounted.root);
  return { ...mounted, close, press, section, shown };
}

type Screen = Awaited<ReturnType<typeof open>>;

/** Nothing of the access is on the screen, and no customer is left in the document. */
function expectAccessGone(screen: Screen) {
  expect(screen.shown()).not.toContain("Ver clientes");
  expect(screen.shown()).not.toContain(IN_FORCE);
  expect(screen.shown()).not.toContain("Encerrar acesso agora");
  expect(screen.shown()).not.toContain("Atualizar a lista");
  expect(screen.root.textContent).not.toContain(FIRST);
  expect(byTag(screen.root, "table")).toHaveLength(0);
}

describe("o fechamento confirmado do atendimento", () => {
  it.each([
    ["fecha agora", true],
    ["já estava fechado", false],
  ])(
    "%s e a releitura falha: a seção de acesso sai da tela",
    async (_, changed) => {
      const screen = await open([
        page(FIRST, NEXT),
        closed(changed),
        unreadable(),
      ]);
      await screen.press("Ver clientes");
      expect(screen.shown()).toContain(FIRST);
      expect(screen.shown()).toContain(IN_FORCE);

      await screen.close();

      expectAccessGone(screen);
      expect(alertOf(screen.root)?.textContent).toBe(CLOSED_NOT_SHOWN);
      expect(screen.document.activeElement).toBe(alertOf(screen.root));
    }
  );

  it("a seção sai antes de a releitura responder", async () => {
    const reread = pending();
    const screen = await open([page(FIRST, null), closed(true), reread.answer]);
    await screen.press("Ver clientes");

    await screen.close();

    expect(screen.calls.at(-1)?.init.method).toBe("GET");
    expectAccessGone(screen);
  });

  it("uma página em voo não é desenhada", async () => {
    const held = pending();
    const screen = await open([
      page(FIRST, NEXT),
      held.answer,
      closed(true),
      unreadable(),
    ]);
    await screen.press("Ver clientes");
    await screen.press("Carregar mais");
    await screen.close();

    held.release(page(SECOND, null));
    await flush();

    expectAccessGone(screen);
    expect(screen.root.textContent).not.toContain(SECOND);
  });
});

describe("o fechamento que não se confirma", () => {
  it.each([
    ["recusado", json({ error: "forbidden" }, 403), undefined],
    ["com a resolução recusada", json({ error: "invalid" }, 400), undefined],
    ["sem resposta certa", unreadable(), CLOSE_UNKNOWN],
    ["sem resposta", new Error("offline"), CLOSE_UNKNOWN],
  ])("%s: a seção de acesso fica como está", async (_, answer, said) => {
    const screen = await open([page(FIRST, NEXT), answer]);
    await screen.press("Ver clientes");

    await screen.close();

    expect(screen.calls.at(-1)?.init.method).toBe("POST");
    expect(screen.section().hasAttribute("hidden")).toBe(false);
    expect(screen.shown()).toContain(IN_FORCE);
    expect(screen.shown()).toContain(FIRST);
    expect(buttons(screen.root, "Atualizar a lista")).toHaveLength(1);
    expect(buttons(screen.root, "Encerrar acesso agora")).toHaveLength(1);
    expect(buttons(screen.root, "Carregar mais")).toHaveLength(1);
    if (said !== undefined) {
      expect(alertOf(screen.root)?.textContent).toBe(said);
    }
  });
});
