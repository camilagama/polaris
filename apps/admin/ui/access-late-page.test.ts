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
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";

/** A page of customers asked while the access was in force and answered later, with nothing done in between. */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NEXT = "0199e0e0-0000-7000-8000-0000000000b2";
const NOW = "2026-10-28T15:07:00.000Z";
const ENDS = "2026-10-28T15:12:00.000Z";
const JUST_BEFORE_ENDS = "2026-10-28T15:11:59.999Z";
const ENDED = "O acesso acabou.";
const FIRST = "M*** S***";
const SECOND = "S*** L***";
const PHONE = "+55 11 98888-7777";
const CUSTOMER = "0199c1c1-0000-7000-8000-000000000001";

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
        id: CUSTOMER,
        name,
        phone: "***",
      },
    ],
    next,
  });

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

async function open(answers: Answer[]) {
  const clock = { at: new Date(NOW) };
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
    () => clock.at,
    screenContext({ id: CASE, screen: "caso" })
  );
  const press = async (text: string, focused = true) => {
    const [target] = buttons(mounted.root, text);
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    if (focused) {
      target.focus();
    }
    target.click();
    await flush();
  };
  const arrive = async (
    release: (response: Response) => void,
    response: Response,
    at: string
  ) => {
    clock.at = new Date(at);
    release(response);
    await flush();
  };
  const section = () =>
    allElements(mounted.root).find(
      (element) => element.getAttribute("aria-labelledby") === "acesso-titulo"
    ) as FakeElement;
  const status = () =>
    byTag(section(), "p").find(
      (element) => element.getAttribute("role") === "status"
    ) as FakeElement;
  const shown = () => visibleText(mounted.root);
  return { ...mounted, arrive, press, shown, status };
}

describe("a página de clientes que chega depois do fim do acesso", () => {
  it("a primeira: nada dela é desenhado, e o aviso recebe o foco que estava na lista pedida", async () => {
    const held = pending();
    const mounted = await open([held.answer]);
    await mounted.press("Ver clientes");
    await mounted.arrive(held.release, page(FIRST, NEXT), ENDS);

    expect(mounted.root.textContent).not.toContain(FIRST);
    expect(byTag(mounted.root, "table")).toHaveLength(0);
    expect(buttons(mounted.root, "Carregar mais")).toHaveLength(0);
    expect(buttons(mounted.root, "Ver clientes")).toHaveLength(0);
    expect(buttons(mounted.root, "Atualizar a lista")).toHaveLength(0);
    expect(buttons(mounted.root, "Dar acesso aos clientes")).toHaveLength(1);
    expect(mounted.status().textContent).toBe(ENDED);
    expect(mounted.document.activeElement).toBe(mounted.status());
    expect(mounted.shown()).not.toContain("Clientes lidos.");
  });

  it("com o foco fora da seção: o aviso é dito sem tomar o foco", async () => {
    const held = pending();
    const mounted = await open([held.answer]);
    await mounted.press("Ver clientes", false);
    const before = mounted.document.activeElement;
    await mounted.arrive(held.release, page(FIRST, null), ENDS);

    expect(mounted.root.textContent).not.toContain(FIRST);
    expect(mounted.status().textContent).toBe(ENDED);
    expect(mounted.document.activeElement).toBe(before);
  });

  it("a seguinte: as páginas já lidas saem com ela", async () => {
    const held = pending();
    const mounted = await open([page(FIRST, NEXT), held.answer]);
    await mounted.press("Ver clientes");
    expect(mounted.shown()).toContain(FIRST);
    await mounted.press("Carregar mais");
    await mounted.arrive(held.release, page(SECOND, null), ENDS);

    expect(mounted.root.textContent).not.toContain(FIRST);
    expect(mounted.root.textContent).not.toContain(SECOND);
    expect(byTag(mounted.root, "table")).toHaveLength(0);
    expect(mounted.status().textContent).toBe(ENDED);
  });

  it("um instante antes do fim: a página é desenhada", async () => {
    const held = pending();
    const mounted = await open([held.answer]);
    await mounted.press("Ver clientes");
    await mounted.arrive(held.release, page(FIRST, null), JUST_BEFORE_ENDS);

    expect(mounted.shown()).toContain(FIRST);
    expect(mounted.status().textContent).toBe(
      "Clientes lidos. Estão mascarados."
    );
  });
});

describe("o valor revelado que chega depois do fim do acesso", () => {
  it("não é escrito na tela", async () => {
    const held = pending();
    const mounted = await open([page(FIRST, null), held.answer]);
    await mounted.press("Ver clientes");
    await mounted.press("Revelar ▾");
    await mounted.press("Telefone");
    await mounted.press("Revelar o telefone deste cliente");
    await mounted.arrive(
      held.release,
      json({ customerId: CUSTOMER, field: "phone", value: PHONE }),
      ENDS
    );

    expect(mounted.calls.at(-1)?.path).toContain("reveal");
    expect(mounted.root.textContent).not.toContain(PHONE);
    expect(mounted.root.textContent).not.toContain(FIRST);
    expect(mounted.status().textContent).toBe(ENDED);
  });
});
