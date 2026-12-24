import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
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
import { CLOSE_UNKNOWN, CLOSED_NOT_SHOWN } from "./views/case";

/**
 * The case screen after a confirmed close whose read fails: nothing that says the case is open, or acts on the store
 * with it, stays on the screen. A store command still unanswered keeps its panel, which is where its answer is said.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = "2026-10-28T15:07:00.000Z";
const ENDS = "2026-10-28T16:07:00.000Z";
const RELOAD = "Recarregar o atendimento";
const CONFIRM_CLOSE = "Confirmar o fechamento do atendimento";
const SUSPEND_REFUSED = "O atendimento não está mais aberto. Nada foi mudado.";
const GRANT_REFUSED =
  "O atendimento não está aberto ou não é desta loja, ou o pedido não foi aceito. Nada foi mudado.";
const PANELS = [
  "loja-acoes-titulo",
  "plano-titulo",
  "loja-interna-titulo",
  "acesso-titulo",
];
const STORE_ACTIONS = [
  "Suspender a loja",
  "Dar uma liberação temporária",
  "Marcar como loja interna do Polaris",
  "Fechar atendimento",
  "Dar acesso aos clientes",
  "Encerrar acesso agora",
];

const ALL = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "organization:classify",
    "organization:suspend",
    "tenant_access:grant",
    "tenant_data:read",
  ],
};

const OPENED = {
  createdAt: "2026-10-28T13:05:00.000Z",
  detail: null,
  entityId: CASE,
  entityType: "support_case",
  eventType: "support_case.opened",
  id: "0199e0e0-0000-7000-8000-0000000000e1",
  principalId: OWNER.principal.id,
};

function detail(
  overrides: Partial<SupportCaseDetail["case"]> = {},
  grants: SupportCaseDetail["grants"] = []
): SupportCaseDetail {
  return {
    audit: [OPENED],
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
      ...overrides,
    },
    grants,
  };
}

const inForce = [
  {
    active: true,
    expiresAt: ENDS,
    id: "0199d0d0-0000-7000-8000-0000000000a1",
    principalId: OWNER.principal.id,
    revokedAt: null,
    startsAt: NOW,
  },
];

const closedDetail = () =>
  json(
    detail({
      closedAt: "2026-10-28T15:07:00.000Z",
      status: "closed",
    })
  );
const state = () => json(diagnostics({ id: STORE, status: "active" }));
const closed = (changed = true) =>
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

/** The buttons a person can see with this text: none inside a hidden part. */
function seen(root: FakeElement, text: string): FakeElement[] {
  if (root.hasAttribute("hidden")) {
    return [];
  }
  return root.children.flatMap((child) =>
    child.tagName === "button" && child.textContent === text
      ? seen(child, text).concat(child.hasAttribute("hidden") ? [] : [child])
      : seen(child, text)
  );
}

async function open(answers: Answer[], read = detail({}, inForce)) {
  const mounted = await mount(
    [json(read), state(), ...answers],
    json(ALL),
    () => new Date(NOW),
    screenContext({ id: CASE, screen: "caso" })
  );
  const press = async (text: string) => {
    const [target] = seen(mounted.root, text);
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
    await press(CONFIRM_CLOSE);
  };
  const shown = () => visibleText(mounted.root);
  return { ...mounted, close, press, shown };
}

type Screen = Awaited<ReturnType<typeof open>>;

function expectNothingSaysOpen(screen: Screen) {
  const text = screen.shown();
  expect(text).not.toContain("Estado");
  expect(text).not.toContain(": ativo.");
  expect(text).not.toContain("Acesso ativo até");
  expect(text).not.toContain("Revise antes de fechar");
  expect(seen(screen.root, "Fechar atendimento")).toHaveLength(0);
  expect(seen(screen.root, CONFIRM_CLOSE)).toHaveLength(0);
  expect(seen(screen.root, RELOAD).length).toBeGreaterThan(0);
}

/** The case's facts that are still true, its history of events, the notice and the button: no panel acts. */
function expectOnlyWhatIsStillTrue(screen: Screen) {
  expectNothingSaysOpen(screen);
  expect(seen(screen.root, RELOAD)).toHaveLength(1);
  for (const action of [...STORE_ACTIONS, "Voltar"]) {
    expect(seen(screen.root, action)).toHaveLength(0);
  }
  for (const id of PANELS) {
    const found = allElements(screen.root).find(
      (element) => element.getAttribute("aria-labelledby") === id
    );
    expect(found?.hasAttribute("hidden")).toBe(true);
  }
  expect(alertOf(screen.root)?.textContent).toBe(CLOSED_NOT_SHOWN);
  expect(screen.document.activeElement).toBe(alertOf(screen.root));
  expect(screen.shown()).toContain("Loja da Ana");
  expect(screen.shown()).toContain("Dono não acha um cliente");
  expect(screen.shown()).toContain("O que foi feito neste atendimento");
}

describe("fechamento confirmado e releitura com falha", () => {
  it.each([
    ["fecha agora", true],
    ["já estava fechado", false],
  ])(
    "%s: saem o estado, os acessos do histórico e os painéis",
    async (_, changed) => {
      const screen = await open([closed(changed), unreadable()]);
      expect(screen.shown()).toContain("EstadoAberto");
      expect(screen.shown()).toContain(": ativo.");

      await screen.close();

      expectOnlyWhatIsStillTrue(screen);
    }
  );

  it("sem acesso no histórico, a indicação de dar um acesso sai junto", async () => {
    const screen = await open([closed(), unreadable()], detail());
    expect(screen.shown()).toContain("Nenhum acesso temporário");

    await screen.close();

    expect(screen.shown()).not.toContain("Nenhum acesso temporário");
    expectOnlyWhatIsStillTrue(screen);
  });

  it("releitura 200 sem os campos esperados: a tela antiga sai e o botão fica", async () => {
    const screen = await open([closed(), json({})]);

    await screen.close();

    expectOnlyWhatIsStillTrue(screen);
  });

  it("a releitura que depois dá certo mostra o atendimento fechado, sem o botão", async () => {
    const screen = await open([closed(), unreadable(), closedDetail()]);
    await screen.close();

    await screen.press(RELOAD);

    expect(screen.shown()).toContain("Atendimento fechado em");
    expect(screen.shown()).toContain("EstadoFechado");
    expect(buttons(screen.root, RELOAD)).toHaveLength(0);
    expect(screen.document.activeElement?.getAttribute("id")).toBe(
      "caso-titulo"
    );
  });

  it("a releitura que falha de novo diz a falha e não traz a tela antiga de volta", async () => {
    const screen = await open([closed(), unreadable(), unreadable()]);
    await screen.close();

    await screen.press(RELOAD);

    expectNothingSaysOpen(screen);
    expect(alertOf(screen.root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
  });

  it("outra releitura pedida no meio, que também falha, não deixa a tela antiga", async () => {
    const reread = pending();
    const screen = await open([
      json({ error: "invalid" }, 400),
      closed(false),
      reread.answer,
      unreadable(),
    ]);
    await screen.press("Suspender a loja");
    await screen.press("Confirmar suspensão da loja");
    await screen.close();

    await screen.press(RELOAD);
    reread.release(unreadable());
    await flush();

    expectNothingSaysOpen(screen);
  });
});

/** A panel of the store by its heading. */
const panel = (screen: Screen, id: string) =>
  allElements(screen.root).find(
    (element) => element.getAttribute("aria-labelledby") === id
  ) as FakeElement;

async function sendGrant(screen: Screen) {
  await screen.press("Dar uma liberação temporária");
  const key = byId(screen.root, "concessao-chave");
  key.value = "variants.active.max";
  key.dispatch("change");
  byId(screen.root, "concessao-valor").value = "2000";
  byId(screen.root, "concessao-horas").value = "48";
  byId(screen.root, "concessao-motivo").value = "Compensação pela queda";
  await screen.press("Revisar a liberação temporária");
  await screen.press("Confirmar liberação temporária");
}

const STORE_PANELS = PANELS.filter((id) => id !== "acesso-titulo");

const activeGrant = () =>
  json({
    ...diagnostics({ id: STORE, status: "active" }),
    grants: [
      {
        expiresAt: "2026-11-02T15:00:00.000Z",
        flagValue: null,
        id: "0199c0c0-0000-7000-8000-0000000000a1",
        key: "variants.active.max",
        limitValue: 2000,
        revokedAt: null,
        startsAt: NOW,
      },
    ],
  });

const commands = [
  {
    answer: () => json({ error: "invalid" }, 400),
    name: "suspender",
    panelId: "loja-acoes-titulo",
    said: SUSPEND_REFUSED,
    send: async (screen: Screen) => {
      await screen.press("Suspender a loja");
      await screen.press("Confirmar suspensão da loja");
    },
  },
  {
    answer: () => json({ error: "invalid" }, 400),
    name: "dar liberação temporária",
    panelId: "plano-titulo",
    said: GRANT_REFUSED,
    send: sendGrant,
  },
  {
    answer: () => json({ changed: true, internal: true }),
    name: "marcar loja interna",
    panelId: "loja-interna-titulo",
    said: "A loja está marcada como interna",
    send: (screen: Screen) =>
      screen.press("Marcar como loja interna do Polaris"),
  },
  {
    answer: () => json({ error: "invalid" }, 400),
    before: [activeGrant],
    name: "encerrar liberação temporária",
    panelId: "plano-titulo",
    said: GRANT_REFUSED,
    send: async (screen: Screen) => {
      await screen.press("Ver liberações temporárias em vigor");
      await screen.press("Encerrar liberação temporária");
      await screen.press("Confirmar encerramento da liberação temporária");
    },
  },
];

const hiddenPanels = (screen: Screen) =>
  STORE_PANELS.filter((id) => panel(screen, id).hasAttribute("hidden"));

describe("comando da loja ainda sem resposta no fechamento", () => {
  it.each(commands)(
    "$name: só o painel dele fica, e diz a resposta quando ela chega",
    async ({ answer, before = [], panelId, said, send }) => {
      const command = pending();
      const screen = await open([
        ...before.map((read) => read()),
        command.answer,
        closed(),
        unreadable(),
      ]);
      await send(screen);

      await screen.close();

      expectNothingSaysOpen(screen);
      expect(hiddenPanels(screen)).toEqual(
        STORE_PANELS.filter((id) => id !== panelId)
      );
      expect(alertOf(screen.root)?.textContent).toBe(CLOSED_NOT_SHOWN);

      command.release(answer());
      await flush();

      expect(screen.shown()).toContain(said);
    }
  );

  it.each(commands)(
    "$name: a resposta que chega antes de a releitura falhar não se perde",
    async ({ answer, before = [], said, send }) => {
      const command = pending();
      const reread = pending();
      const screen = await open([
        ...before.map((read) => read()),
        command.answer,
        closed(),
        reread.answer,
      ]);
      await send(screen);
      await screen.close();

      command.release(answer());
      await flush();
      reread.release(unreadable());
      await flush();

      expectNothingSaysOpen(screen);
      expect(screen.shown()).toContain(said);
    }
  );

  it("enviado com o fechamento em voo: o painel fica e diz a resposta que chega depois", async () => {
    const close = pending();
    const command = pending();
    const screen = await open([close.answer, command.answer, unreadable()]);
    await screen.close();
    await screen.press("Suspender a loja");
    await screen.press("Confirmar suspensão da loja");

    close.release(closed());
    await flush();
    command.release(json({ error: "invalid" }, 400));
    await flush();

    expect(hiddenPanels(screen)).toEqual(
      STORE_PANELS.filter((id) => id !== "loja-acoes-titulo")
    );
    expect(screen.shown()).toContain(SUSPEND_REFUSED);
  });

  it("já respondido: o painel sai", async () => {
    const screen = await open([
      json({ changed: true, internal: true }),
      closed(),
      unreadable(),
    ]);
    await screen.press("Marcar como loja interna do Polaris");

    await screen.close();

    expectOnlyWhatIsStillTrue(screen);
  });
});

describe("acesso respondido antes do fechamento, que redesenha a tela", () => {
  const redrawn = async (
    closeAnswer: Response,
    redraw: SupportCaseDetail,
    ...after: Answer[]
  ) => {
    const give = pending();
    const close = pending();
    const screen = await open(
      [
        give.answer,
        close.answer,
        json(redraw),
        ...(redraw.case.status === "open" ? [state()] : []),
        ...after,
      ],
      detail()
    );
    await screen.press("Dar acesso aos clientes");
    await screen.press("Revisar o acesso");
    await screen.press("Confirmar acesso");
    await screen.close();
    give.release(
      json({ expiresAt: ENDS, id: "0199d0d0-0000-7000-8000-0000000000a1" })
    );
    await flush();
    close.release(closeAnswer);
    await flush();
    return screen;
  };

  it("releitura com falha: o botão fica junto do aviso e a tela antiga sai", async () => {
    const screen = await redrawn(
      closed(),
      detail({}, inForce),
      unreadable(),
      closedDetail()
    );

    expectOnlyWhatIsStillTrue(screen);

    await screen.press(RELOAD);

    expect(screen.shown()).toContain("Atendimento fechado em");
  });

  it("redesenhada já fechada: o que é verdade fica, com o botão junto do aviso", async () => {
    const alreadyClosed = detail(
      { closedAt: NOW, status: "closed" },
      inForce.map((grant) => ({ ...grant, active: false, revokedAt: NOW }))
    );
    const screen = await redrawn(closed(), alreadyClosed, unreadable());

    expect(screen.shown()).toContain("EstadoFechado");
    expect(screen.shown()).toContain(": encerrado em");
    expect(seen(screen.root, RELOAD)).toHaveLength(1);
    expect(alertOf(screen.root)?.textContent).toBe(CLOSED_NOT_SHOWN);
  });

  it("fechamento sem resposta certa: o botão fica junto do aviso", async () => {
    const screen = await redrawn(
      unreadable(),
      detail({}, inForce),
      closedDetail()
    );

    expect(alertOf(screen.root)?.textContent).toBe(CLOSE_UNKNOWN);
    expect(seen(screen.root, RELOAD)).toHaveLength(1);

    await screen.press(RELOAD);

    expect(screen.shown()).toContain("Atendimento fechado em");
    expect(buttons(screen.root, RELOAD)).toHaveLength(0);
  });

  it.each([
    ["confirmado", [closed(), unreadable()], CLOSED_NOT_SHOWN],
    ["sem resposta certa", [unreadable()], CLOSE_UNKNOWN],
  ])(
    "fechar de novo pelo painel redesenhado, %s e sem releitura: um botão só",
    async (_, second, said) => {
      const screen = await redrawn(
        unreadable(),
        detail({}, inForce),
        ...second
      );

      await screen.close();

      expect(seen(screen.root, RELOAD)).toHaveLength(1);
      expect(alertOf(screen.root)?.textContent).toBe(said);
      expect(screen.document.activeElement).toBe(alertOf(screen.root));
    }
  );
});

describe("dois fechamentos em voo, o do painel antigo e o do redesenhado", () => {
  it.each([
    {
      name: "o antigo confirma e depois o novo fica sem resposta certa",
      newAnswer: unreadable,
      newFirst: false,
      oldAnswer: () => closed(),
    },
    {
      name: "o antigo confirma e depois o novo confirma",
      newAnswer: () => closed(false),
      newFirst: false,
      oldAnswer: () => closed(),
    },
    {
      name: "o novo e depois o antigo ficam sem resposta certa",
      newAnswer: unreadable,
      newFirst: true,
      oldAnswer: unreadable,
    },
    {
      name: "o novo fica sem resposta certa e depois o antigo confirma",
      newAnswer: unreadable,
      newFirst: true,
      oldAnswer: () => closed(),
    },
  ])("$name: um botão só na tela", async (order) => {
    const give = pending();
    const older = pending();
    const newer = pending();
    const screen = await open(
      [
        give.answer,
        older.answer,
        json(detail({}, inForce)),
        state(),
        newer.answer,
        unreadable(),
        unreadable(),
      ],
      detail()
    );
    await screen.press("Dar acesso aos clientes");
    await screen.press("Revisar o acesso");
    await screen.press("Confirmar acesso");
    await screen.close();
    give.release(
      json({ expiresAt: ENDS, id: "0199d0d0-0000-7000-8000-0000000000a1" })
    );
    await flush();
    await screen.close();

    const answerOld = () => older.release(order.oldAnswer());
    const answerNew = () => newer.release(order.newAnswer());
    const [first, last] = order.newFirst
      ? [answerNew, answerOld]
      : [answerOld, answerNew];
    first();
    await flush();
    last();
    await flush();

    expect(seen(screen.root, RELOAD)).toHaveLength(1);
    expect(screen.document.activeElement).toBe(alertOf(screen.root));
  });
});

describe("resposta 200 que não diz fechado", () => {
  it.each([
    ["sem status", { changed: true, id: CASE }],
    ["com outro status", { changed: true, id: CASE, status: "open" }],
    ["vazia", {}],
  ])("%s: a seção de acesso fica como está", async (_, body) => {
    const screen = await open([json(body)]);

    await screen.close();

    const access = panel(screen, "acesso-titulo");
    expect(access.hasAttribute("hidden")).toBe(false);
    expect(visibleText(access)).toContain("Acesso ativo até");
    expect(seen(screen.root, "Encerrar acesso agora")).toHaveLength(1);
    expect(screen.shown()).toContain("Aberto");
    expect(alertOf(screen.root)?.textContent).toBe(CLOSE_UNKNOWN);
  });
});
