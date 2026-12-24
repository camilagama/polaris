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
import { ACCESS_UNDO } from "./views/access";
import { CLOSE_UNKNOWN, CLOSED_NOT_SHOWN } from "./views/case";
import {
  END_UNKNOWN,
  GRANT_UNKNOWN,
  NOTHING_ENDED,
} from "./views/entitlements";

/**
 * The store panel kept on screen after a confirmed close whose read fails: once it says the answer of its command, only
 * its title and that sentence stay. And after a close with no certain answer, one reload button and its notice stay.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const NOW = "2026-10-28T15:07:00.000Z";
const RELOAD = "Recarregar o atendimento";
const SUSPEND_REFUSED = "O atendimento não está mais aberto. Nada foi mudado.";
const GRANT_REFUSED =
  "O atendimento não está aberto ou não é desta loja, ou o pedido não foi aceito. Nada foi mudado.";

const SUSPENSION = "loja-acoes-titulo";
const PLAN = "plano-titulo";
const INTERNAL = "loja-interna-titulo";
const TITLES: Readonly<Record<string, string>> = {
  [INTERNAL]: "Loja interna",
  [PLAN]: "Dar plano ou limite temporário",
  [SUSPENSION]: "Suspender ou reativar a loja",
};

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

function detail(): SupportCaseDetail {
  return {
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
    grants: [],
  };
}

const state = (status = "active") => json(diagnostics({ id: STORE, status }));
const withGrant = () =>
  json({
    ...diagnostics({ id: STORE, status: "active" }),
    grants: [
      {
        expiresAt: "2026-11-02T15:00:00.000Z",
        flagValue: null,
        id: GRANT,
        key: "variants.active.max",
        limitValue: 2000,
        revokedAt: null,
        startsAt: NOW,
      },
    ],
  });
const closed = () => json({ changed: true, id: CASE, status: "closed" });
const unreadable = () => json({ error: "unavailable" }, 503);
const refused = () => json({ error: "invalid" }, 400);
const forbidden = () => json({ error: "forbidden" }, 403);

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

/** What a person can see under `root` with one of these tags: nothing inside a hidden part. */
function seenTags(root: FakeElement, tags: readonly string[]): FakeElement[] {
  if (root.hasAttribute("hidden")) {
    return [];
  }
  return [
    ...(tags.includes(root.tagName) ? [root] : []),
    ...root.children.flatMap((child) => seenTags(child, tags)),
  ];
}

const seen = (root: FakeElement, text: string) =>
  seenTags(root, ["button"]).filter((button) => button.textContent === text);

async function open(answers: Answer[], status?: string) {
  const mounted = await mount(
    [json(detail()), state(status), ...answers],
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
    await press("Confirmar o fechamento do atendimento");
  };
  const panel = (id: string) =>
    allElements(mounted.root).find(
      (element) => element.getAttribute("aria-labelledby") === id
    ) as FakeElement;
  const respond = async (
    command: ReturnType<typeof pending>,
    response: Response
  ) => {
    command.release(response);
    await flush();
  };
  return { ...mounted, close, panel, press, respond };
}

type Screen = Awaited<ReturnType<typeof open>>;

async function reviewGrant(screen: Screen, hours = "48") {
  await screen.press("Dar uma liberação temporária");
  const key = byId(screen.root, "concessao-chave");
  key.value = "variants.active.max";
  key.dispatch("change");
  byId(screen.root, "concessao-valor").value = "2000";
  byId(screen.root, "concessao-horas").value = hours;
  byId(screen.root, "concessao-motivo").value = "Compensação pela queda";
  await screen.press("Revisar a liberação temporária");
}

const suspend = async (screen: Screen) => {
  await screen.press("Suspender a loja");
  await screen.press("Confirmar suspensão da loja");
};
const reactivate = async (screen: Screen) => {
  await screen.press("Reativar a loja");
  await screen.press("Confirmar reativação da loja");
};
const giveGrant = async (screen: Screen, hours?: string) => {
  await reviewGrant(screen, hours);
  await screen.press("Confirmar liberação temporária");
};
const endGrant = async (screen: Screen) => {
  await screen.press("Ver liberações temporárias em vigor");
  await screen.press("Encerrar liberação temporária");
  await screen.press("Confirmar encerramento da liberação temporária");
};
const markInternal = (screen: Screen) =>
  screen.press("Marcar como loja interna do Polaris");

interface Case {
  /** What the server answers to the reads the panel makes before the command. */
  before?: () => Response[];
  /** What the server answers to the read the panel makes after the answer. */
  followUp?: () => Response[];
  name: string;
  panel: string;
  /** What the server answers to the command. */
  reply: () => Response;
  /** The one sentence the panel says about it. */
  said: string;
  send: (screen: Screen) => Promise<unknown>;
  /** The state the store is in when the screen opens. */
  status?: string;
}

const CASES: Case[] = [
  {
    followUp: () => [state("suspended")],
    name: "suspender, aceita",
    panel: SUSPENSION,
    reply: () => json({ changed: true, revokedLeases: 2, status: "suspended" }),
    said: "Loja suspensa às 12:07. 2 autorizações offline revogadas.",
    send: suspend,
  },
  {
    name: "suspender, recusada",
    panel: SUSPENSION,
    reply: refused,
    said: SUSPEND_REFUSED,
    send: suspend,
  },
  {
    name: "suspender, sem permissão",
    panel: SUSPENSION,
    reply: forbidden,
    said: PROBLEM_TEXT.forbidden,
    send: suspend,
  },
  {
    name: "suspender, sem resposta certa",
    panel: SUSPENSION,
    reply: unreadable,
    said: "Não deu para confirmar se a loja foi suspensa. Releia a situação antes de tentar de novo.",
    send: suspend,
  },
  {
    followUp: () => [state()],
    name: "reativar, aceita",
    panel: SUSPENSION,
    reply: () => json({ changed: true, status: "active" }),
    said: "Loja reativada às 12:07.",
    send: reactivate,
    status: "suspended",
  },
  {
    name: "marcar loja interna, aceita",
    panel: INTERNAL,
    reply: () => json({ changed: true, internal: true }),
    said: "A loja está marcada como interna e saiu do funil de ativação.",
    send: markInternal,
  },
  {
    name: "marcar loja interna, recusada",
    panel: INTERNAL,
    reply: refused,
    said: "O pedido não foi aceito. Recarregue a página.",
    send: markInternal,
  },
  {
    name: "marcar loja interna, sem resposta certa",
    panel: INTERNAL,
    reply: unreadable,
    said: "Não deu para confirmar se a marca foi gravada. Repetir é seguro: tente de novo.",
    send: markInternal,
  },
  {
    followUp: () => [withGrant()],
    name: "dar liberação, aceita",
    panel: PLAN,
    reply: () => json({ created: true, id: GRANT, outcomeRecorded: true }),
    said: "Liberação temporária dada às 12:07. A data em que acaba é a da lista.",
    send: (screen: Screen) => giveGrant(screen),
  },
  {
    name: "dar liberação, recusada",
    panel: PLAN,
    reply: refused,
    said: GRANT_REFUSED,
    send: (screen: Screen) => giveGrant(screen),
  },
  {
    name: "dar liberação, sem permissão",
    panel: PLAN,
    reply: forbidden,
    said: PROBLEM_TEXT.forbidden,
    send: (screen: Screen) => giveGrant(screen),
  },
  {
    name: "dar liberação, sem resposta certa",
    panel: PLAN,
    reply: unreadable,
    said: GRANT_UNKNOWN,
    send: (screen: Screen) => giveGrant(screen),
  },
  {
    before: () => [withGrant()],
    followUp: () => [state()],
    name: "encerrar liberação, aceita",
    panel: PLAN,
    reply: () => json({ outcomeRecorded: true, revoked: true }),
    said: "Liberação temporária encerrada às 12:07.",
    send: endGrant,
  },
  {
    before: () => [withGrant()],
    followUp: () => [state()],
    name: "encerrar liberação, já encerrada",
    panel: PLAN,
    reply: () => json({ outcomeRecorded: true, revoked: false }),
    said: NOTHING_ENDED,
    send: endGrant,
  },
  {
    before: () => [withGrant()],
    name: "encerrar liberação, recusada",
    panel: PLAN,
    reply: refused,
    said: GRANT_REFUSED,
    send: endGrant,
  },
  {
    before: () => [withGrant()],
    name: "encerrar liberação, sem resposta certa",
    panel: PLAN,
    reply: unreadable,
    said: END_UNKNOWN,
    send: endGrant,
  },
];

function expectOnlyTitleAndAnswer(screen: Screen, { panel, said }: Case) {
  const kept = screen.panel(panel);
  expect(visibleText(kept)).toBe(`${TITLES[panel]}${said}`);
  expect(seenTags(kept, ["button", "input", "select"])).toEqual([]);
  expect(seen(screen.root, RELOAD)).toHaveLength(1);
}

/** The element that says the sentence: a status or an alert, announced to a screen reader. */
function expectAnnounced(screen: Screen, { panel, said }: Case) {
  const line = seenTags(screen.panel(panel), ["p"]).find(
    (element) => element.textContent === said
  );
  expect(
    line?.getAttribute("role") ?? line?.getAttribute("aria-live")
  ).toBeTruthy();
  return line;
}

const beforeAnswers = (spec: Case) => spec.before?.() ?? [];
const followUps = (spec: Case) => spec.followUp?.() ?? [];

describe("painel mantido depois do fechamento com releitura que falhou", () => {
  it.each(CASES)(
    "$name: a resposta chega depois e ficam só o título e a frase",
    async (spec) => {
      const command = pending();
      const screen = await open(
        [
          ...beforeAnswers(spec),
          command.answer,
          closed(),
          unreadable(),
          ...followUps(spec),
        ],
        spec.status
      );
      await spec.send(screen);
      await screen.close();

      await screen.respond(command, spec.reply());

      expectOnlyTitleAndAnswer(screen, spec);
      const line = expectAnnounced(screen, spec);
      expect(screen.panel(spec.panel).contains(line ?? null)).toBe(true);
      expect(screen.document.activeElement?.textContent).toBe(spec.said);
    }
  );

  it.each(CASES)(
    "$name: a resposta que chega antes de a releitura falhar",
    async (spec) => {
      const command = pending();
      const reread = pending();
      const screen = await open(
        [
          ...beforeAnswers(spec),
          command.answer,
          closed(),
          reread.answer,
          ...followUps(spec),
        ],
        spec.status
      );
      await spec.send(screen);
      await screen.close();
      await screen.respond(command, spec.reply());

      await screen.respond(reread, unreadable());

      expectOnlyTitleAndAnswer(screen, spec);
      expectAnnounced(screen, spec);
      expect(screen.document.activeElement).toBe(alertOf(screen.root));
      expect(alertOf(screen.root)?.textContent).toBe(CLOSED_NOT_SHOWN);
    }
  );

  it.each(CASES)(
    "$name: a resposta que chega com o fechamento ainda em voo",
    async (spec) => {
      const command = pending();
      const close = pending();
      const screen = await open(
        [
          ...beforeAnswers(spec),
          command.answer,
          close.answer,
          ...followUps(spec),
          unreadable(),
        ],
        spec.status
      );
      await spec.send(screen);
      await screen.close();
      await screen.respond(command, spec.reply());

      await screen.respond(close, closed());

      expectOnlyTitleAndAnswer(screen, spec);
      expectAnnounced(screen, spec);
    }
  );

  it("releitura nova que falha de novo: o painel segue só com a resposta", async () => {
    const command = pending();
    const spec = CASES[1] as Case;
    const screen = await open([
      command.answer,
      closed(),
      unreadable(),
      unreadable(),
    ]);
    await spec.send(screen);
    await screen.close();
    await screen.respond(command, spec.reply());

    await screen.press(RELOAD);

    expectOnlyTitleAndAnswer(screen, spec);
    expect(alertOf(screen.root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
  });

  it("sem resposta ainda: o painel fica como estava", async () => {
    const command = pending();
    const screen = await open([command.answer, closed(), unreadable()]);
    await suspend(screen);

    await screen.close();

    expect(visibleText(screen.panel(SUSPENSION))).toContain(
      "Situação da loja: Ativa."
    );
  });

  it.each([
    [
      "aceita",
      () => json({ created: true, id: GRANT, outcomeRecorded: true }),
      "Liberação temporária dada às 12:07. A data em que acaba é a da lista.",
    ],
    ["recusada", refused, GRANT_REFUSED],
  ])(
    "painel redesenhado, resposta do anterior %s: o foco em controle que saiu vai para a frase",
    async (_, reply, said) => {
      const give = pending();
      const grant = pending();
      const close = pending();
      const screen = await open([
        give.answer,
        grant.answer,
        close.answer,
        json(detail()),
        state(),
        unreadable(),
        withGrant(),
      ]);
      await screen.press("Dar acesso aos clientes");
      await screen.press("Revisar o acesso");
      expect(visibleText(screen.root)).toContain(ACCESS_UNDO);
      await screen.press("Confirmar acesso");
      await giveGrant(screen);
      await screen.close();
      await screen.respond(
        give,
        json({ expiresAt: NOW, id: "0199d0d0-0000-7000-8000-0000000000a1" })
      );
      await screen.respond(close, closed());
      const [control] = seen(
        screen.panel(PLAN),
        "Dar uma liberação temporária"
      );
      control?.focus();

      await screen.respond(grant, reply());

      const active = screen.document.activeElement;
      expect(active?.textContent).toBe(said);
      expect(active?.getAttribute("tabindex")).toBe("-1");
      expect(seenTags(screen.panel(PLAN), ["button"])).toEqual([]);
    }
  );
});

describe("duas respostas devidas ao mesmo painel de liberação", () => {
  const given = () =>
    json({ expiresAt: NOW, id: "0199d0d0-0000-7000-8000-0000000000a1" });
  const granted = () =>
    json({ created: true, id: GRANT, outcomeRecorded: true });
  const GIVEN =
    "Liberação temporária dada às 12:07. A data em que acaba é a da lista.";

  it.each([
    ["a do painel anterior primeiro", true, refused, granted],
    ["a do painel da tela primeiro", false, refused, granted],
    ["recusa no formulário por último", true, granted, refused],
  ])(
    "%s: nenhuma frase se perde e no fim não sobra controle",
    async (_, oldFirst, oldReply, newReply) => {
      const give = pending();
      const older = pending();
      const newer = pending();
      const close = pending();
      const screen = await open([
        give.answer,
        older.answer,
        close.answer,
        json(detail()),
        state(),
        newer.answer,
        unreadable(),
        withGrant(),
        withGrant(),
      ]);
      await screen.press("Dar acesso aos clientes");
      await screen.press("Revisar o acesso");
      await screen.press("Confirmar acesso");
      await giveGrant(screen);
      await screen.close();
      await screen.respond(give, given());
      // other content: a refusal of the same content as a later send is left unsaid
      await giveGrant(screen, "24");
      await screen.respond(close, closed());

      const old = () => screen.respond(older, oldReply());
      const current = () => screen.respond(newer, newReply());
      const [first, last] = oldFirst ? [old, current] : [current, old];
      await first();
      await last();

      const kept = screen.panel(PLAN);
      expect(visibleText(kept)).toContain(GIVEN);
      expect(visibleText(kept)).toContain(GRANT_REFUSED);
      expect(seenTags(kept, ["button", "input", "select"])).toEqual([]);
      expect(seen(screen.root, RELOAD)).toHaveLength(1);
    }
  );
});

describe("fechamento sem resposta certa: um só Recarregar o atendimento", () => {
  const refusals = CASES.filter((spec) =>
    [
      "suspender, recusada",
      "dar liberação, recusada",
      "encerrar liberação, recusada",
    ].includes(spec.name)
  );

  const expectOneReload = (screen: Screen) => {
    expect(seen(screen.root, RELOAD)).toHaveLength(1);
    expect(alertOf(screen.root)).toBeDefined();
  };

  it.each(refusals)("$name depois do fechamento sem resposta", async (spec) => {
    const command = pending();
    const screen = await open([
      ...beforeAnswers(spec),
      command.answer,
      unreadable(),
    ]);
    await spec.send(screen);
    await screen.close();

    await screen.respond(command, spec.reply());

    expectOneReload(screen);
    expect(visibleText(screen.panel(spec.panel))).toContain(spec.said);
  });

  it.each(refusals)("$name antes do fechamento sem resposta", async (spec) => {
    const screen = await open([
      ...beforeAnswers(spec),
      spec.reply(),
      unreadable(),
    ]);
    await spec.send(screen);

    await screen.close();

    expectOneReload(screen);
    expect(visibleText(screen.panel(spec.panel))).toContain(spec.said);
  });

  it.each(refusals)(
    "$name com o fechamento em voo, que fica sem resposta",
    async (spec) => {
      const command = pending();
      const close = pending();
      const screen = await open([
        ...beforeAnswers(spec),
        command.answer,
        close.answer,
      ]);
      await spec.send(screen);
      await screen.close();
      await screen.respond(command, spec.reply());

      await screen.respond(close, unreadable());

      expectOneReload(screen);
      expect(alertOf(screen.root)?.textContent).toBe(CLOSE_UNKNOWN);
    }
  );

  it("o botão que fica relê o atendimento, e a recusa de depois traz o dela", async () => {
    const screen = await open([
      refused(),
      unreadable(),
      json(detail()),
      state(),
      refused(),
    ]);
    await suspend(screen);
    await screen.close();

    await screen.press(RELOAD);
    await suspend(screen);

    expect(seen(screen.panel(SUSPENSION), RELOAD)).toHaveLength(1);
    expect(seen(screen.root, RELOAD)).toHaveLength(1);
  });
});

describe("releitura pedida antes do fechamento sem resposta certa", () => {
  const given = () =>
    json({ expiresAt: NOW, id: "0199d0d0-0000-7000-8000-0000000000a1" });

  /** An access given, its read of the case still on its way. */
  async function rereading(...after: Answer[]) {
    const reread = pending();
    const close = pending();
    const screen = await open([given(), reread.answer, close.answer, ...after]);
    await screen.press("Dar acesso aos clientes");
    await screen.press("Revisar o acesso");
    await screen.press("Confirmar acesso");
    await screen.close();
    return { close, reread, screen };
  }

  const expectNoticeAndReload = (screen: Screen) => {
    const [caseAlert] = seenTags(screen.root, ["p"]).filter(
      (element) => element.textContent === CLOSE_UNKNOWN
    );
    expect(caseAlert).toBeDefined();
    expect(seen(screen.root, RELOAD)).toHaveLength(1);
  };

  it.each([
    ["com o atendimento", () => json(detail())],
    ["com falha", unreadable],
  ])("volta depois %s: o aviso e o botão ficam", async (_, late) => {
    const { close, reread, screen } = await rereading(state());
    await screen.respond(close, unreadable());

    await screen.respond(reread, late());

    expectNoticeAndReload(screen);
    const section = visibleText(screen.panel("acesso-titulo"));
    expect(section).toContain("Acesso dado. Acaba em");
    expect(section).not.toContain("não deu para reler");
    expect(seen(screen.root, "Reler o atendimento")).toHaveLength(1);
  });

  it("a releitura da página escondida, deixada de lado, não diz que releu", async () => {
    const reread = pending();
    const close = pending();
    const screen = await open([close.answer, reread.answer]);
    await screen.close();
    screen.document.defaultView.dispatch("pagehide");
    await screen.press("Reler o atendimento");
    await screen.respond(close, unreadable());

    await screen.respond(reread, json(detail()));

    expectNoticeAndReload(screen);
    expect(visibleText(screen.root)).not.toContain("Atendimento relido.");
    expect(visibleText(screen.root)).not.toContain(
      "Não deu para reler o atendimento agora."
    );
    expect(seen(screen.root, "Reler o atendimento")).toHaveLength(1);
  });

  it("a seção de acesso oferece a própria releitura, que mostra o atendimento", async () => {
    const { close, reread, screen } = await rereading(json(detail()), state());
    await screen.respond(close, unreadable());
    await screen.respond(reread, json(detail()));

    await screen.press("Reler o atendimento");

    expect(visibleText(screen.root)).not.toContain(CLOSE_UNKNOWN);
    expect(seen(screen.root, RELOAD)).toHaveLength(0);
    expect(seen(screen.root, "Fechar atendimento")).toHaveLength(1);
  });

  it("a releitura pedida depois do fechamento redesenha", async () => {
    const { close, reread, screen } = await rereading(json(detail()), state());
    await screen.respond(close, unreadable());
    await screen.respond(reread, json(detail()));

    await screen.press(RELOAD);

    expect(visibleText(screen.root)).not.toContain(CLOSE_UNKNOWN);
    expect(buttons(screen.root, RELOAD)).toHaveLength(0);
  });

  it("pedida pelo botão de um painel recusado, com o fechamento em voo", async () => {
    const reread = pending();
    const close = pending();
    const screen = await open([refused(), close.answer, reread.answer]);
    await suspend(screen);
    await screen.close();
    await screen.press(RELOAD);
    await screen.respond(close, unreadable());

    await screen.respond(reread, json(detail()));

    expectNoticeAndReload(screen);
  });
});

describe("o último encerramento devido chega calado", () => {
  const ENDED = "Liberação temporária encerrada às 12:07.";
  const ended = (revoked: boolean) => json({ outcomeRecorded: true, revoked });
  const NOTHING_LEFT = [
    ["revoked: false", () => ended(false)],
    ["não encontrada", () => json({ error: "not_found" }, 404)],
  ] as const;

  /** Two ends of the same grant in flight, the first one sent by a panel that was replaced. */
  async function endedTwice() {
    const first = pending();
    const second = pending();
    const screen = await open([
      withGrant(),
      first.answer,
      json({ expiresAt: NOW, id: "0199d0d0-0000-7000-8000-0000000000a1" }),
      json(detail()),
      state(),
      withGrant(),
      second.answer,
    ]);
    await endGrant(screen);
    await screen.press("Dar acesso aos clientes");
    await screen.press("Revisar o acesso");
    await screen.press("Confirmar acesso");
    await endGrant(screen);
    return { first, screen, second };
  }

  const expectOnlyTitleAndSuccess = (screen: Screen) => {
    expectOnlyTitleAndAnswer(screen, {
      panel: PLAN,
      said: ENDED,
    } as Case);
    expectAnnounced(screen, { panel: PLAN, said: ENDED } as Case);
  };

  it.each(NOTHING_LEFT)(
    "%s: o painel fica só com o título e o sucesso",
    async (_, nothing) => {
      const { first, screen, second } = await endedTwice();
      screen.queue.push(closed(), unreadable(), state());
      await screen.close();
      await screen.respond(second, ended(true));

      await screen.respond(first, nothing());

      expectOnlyTitleAndSuccess(screen);
    }
  );

  it.each(NOTHING_LEFT)(
    "%s, com o sucesso dito antes do envio do fechamento: o mesmo",
    async (_, nothing) => {
      const { first, screen, second } = await endedTwice();
      screen.queue.push(state());
      await screen.respond(second, ended(true));
      screen.queue.push(closed(), unreadable());
      await screen.close();

      await screen.respond(first, nothing());

      expectOnlyTitleAndSuccess(screen);
    }
  );

  it("o foco em controle que saiu vai para a frase do sucesso", async () => {
    const { first, screen, second } = await endedTwice();
    screen.queue.push(closed(), unreadable(), state());
    await screen.close();
    await screen.respond(second, ended(true));
    const [control] = seen(screen.panel(PLAN), "Dar uma liberação temporária");
    control?.focus();
    expect(screen.document.activeElement).toBe(control);

    await screen.respond(first, ended(false));

    expect(screen.document.activeElement?.textContent).toBe(ENDED);
    // the line itself: the box around it takes no focus in a browser
    expect(screen.document.activeElement?.getAttribute("role")).toBe("status");
  });

  /** The second end succeeded, and the panel that said it was replaced before the close was sent. */
  async function successOnReplacedPanel() {
    const sent = await endedTwice();
    const { screen, second } = sent;
    screen.queue.push(state());
    await screen.respond(second, ended(true));
    screen.queue.push(
      json({ expiresAt: NOW, id: "0199d0d0-0000-7000-8000-0000000000a2" }),
      json(detail()),
      state()
    );
    await screen.press("Dar acesso aos clientes");
    await screen.press("Revisar o acesso");
    await screen.press("Confirmar acesso");
    screen.queue.push(closed(), unreadable());
    await screen.close();
    return sent;
  }

  it("sem frase nenhuma no painel da tela: fica só o título, e o foco não se perde", async () => {
    const { first, screen } = await successOnReplacedPanel();
    const [control] = seen(screen.panel(PLAN), "Dar uma liberação temporária");
    control?.focus();

    await screen.respond(first, ended(false));

    expect(visibleText(screen.panel(PLAN))).toBe(TITLES[PLAN]);
    expect(seenTags(screen.panel(PLAN), ["button"])).toEqual([]);
    expect(seen(screen.root, RELOAD)).toHaveLength(1);
    expect(screen.document.activeElement?.textContent).toBe(
      "Dados do atendimento"
    );
  });

  it("recusa antiga que não se diz na tela: o painel fica só com o sucesso", async () => {
    const older = pending();
    const screen = await open([
      older.answer,
      json({ expiresAt: NOW, id: "0199d0d0-0000-7000-8000-0000000000a1" }),
      json(detail()),
      state(),
      json({ created: true, id: GRANT, outcomeRecorded: true }),
      withGrant(),
      closed(),
      unreadable(),
    ]);
    await giveGrant(screen);
    await screen.press("Dar acesso aos clientes");
    await screen.press("Revisar o acesso");
    await screen.press("Confirmar acesso");
    // the same content again: its success drops the ID, so the older refusal has nothing true to say on screen
    await giveGrant(screen);
    await screen.close();

    await screen.respond(older, refused());

    const said =
      "Liberação temporária dada às 12:07. A data em que acaba é a da lista.";
    expectOnlyTitleAndAnswer(screen, { panel: PLAN, said } as Case);
  });

  it("recusa antiga que não se diz e painel da tela sem frase: fica só o título", async () => {
    const older = pending();
    const given = (id: string) => [
      json({ expiresAt: NOW, id }),
      json(detail()),
      state(),
    ];
    const screen = await open([
      older.answer,
      ...given("0199d0d0-0000-7000-8000-0000000000a1"),
      json({ created: true, id: GRANT, outcomeRecorded: true }),
      withGrant(),
      ...given("0199d0d0-0000-7000-8000-0000000000a2"),
      closed(),
      unreadable(),
    ]);
    const access = async () => {
      await screen.press("Dar acesso aos clientes");
      await screen.press("Revisar o acesso");
      await screen.press("Confirmar acesso");
    };
    await giveGrant(screen);
    await access();
    await giveGrant(screen);
    await access();
    await screen.close();

    await screen.respond(older, refused());

    expect(visibleText(screen.panel(PLAN))).toBe(TITLES[PLAN]);
    expect(seenTags(screen.panel(PLAN), ["button"])).toEqual([]);
  });

  it("com o foco fora do painel, ele não se mexe", async () => {
    const { first, screen, second } = await endedTwice();
    screen.queue.push(closed(), unreadable(), state());
    await screen.close();
    await screen.respond(second, ended(true));
    const [reload] = seen(screen.root, RELOAD);
    reload?.focus();

    await screen.respond(first, ended(false));

    expect(screen.document.activeElement).toBe(reload);
  });
});
