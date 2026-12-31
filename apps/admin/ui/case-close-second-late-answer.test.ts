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
 * A late answer of a store panel empties the line of the one said before it. The focus on that line goes to the new
 * sentence; a line with nothing written is neither a said sentence nor a place for the focus.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const RELOAD = "Recarregar o atendimento";
const GIVEN =
  "Liberação temporária dada às 12:07. A data em que acaba é a da lista.";
const FORBIDDEN = "Sem permissão para isto.";
const MARKED = "A loja está marcada como interna e saiu do funil de ativação.";
const REFUSED =
  "O atendimento não está aberto ou não é desta loja, ou o pedido não foi aceito. Nada foi mudado.";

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
const closed = () => json({ changed: true, id: CASE, status: "closed" });
const report = () => json(diagnostics({ id: STORE }));

/** What the server answers to a grant, the sentence the panel says about it, and the line that says it. */
const SUCCESS = {
  reply: () => json({ created: true, id: GRANT, outcomeRecorded: true }),
  role: "status",
  said: GIVEN,
};
const NO_PERMISSION = {
  reply: () => json({ error: "forbidden" }, 403),
  role: "alert",
  said: FORBIDDEN,
};
const INVALID = {
  reply: () => json({ error: "invalid" }, 400),
  role: "alert",
  said: REFUSED,
};
type Outcome = typeof SUCCESS;

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

/** What a person can see under `root` with this tag: nothing inside a hidden part. */
function seen(root: FakeElement, tag: string): FakeElement[] {
  if (root.hasAttribute("hidden")) {
    return [];
  }
  return [
    ...(root.tagName === tag ? [root] : []),
    ...root.children.flatMap((child) => seen(child, tag)),
  ];
}

async function open(answers: Answer[], me = OWNER) {
  const page = await mount(
    [json(detail()), ...answers],
    json(me),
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
  const panel = () => {
    const found = allElements(page.root).find(
      (element) => element.getAttribute("aria-labelledby") === "plano-titulo"
    );
    if (found === undefined) {
      throw new Error("no panel");
    }
    return found;
  };
  const respond = async (
    command: ReturnType<typeof pending>,
    outcome: Outcome
  ) => {
    // a success reads the grants again
    if (outcome === SUCCESS) {
      page.queue.push(report());
    }
    command.release(outcome.reply());
    await flush();
  };
  /** The close is confirmed and the case cannot be read again: only the reload button is offered. */
  const closeUnread = async () => {
    page.queue.push(closed(), unavailable());
    await close();
  };
  const focused = () => ({
    role: page.document.activeElement?.getAttribute("role"),
    said: page.document.activeElement?.textContent,
  });
  /** Puts the focus on a line. As a browser does, hiding it then takes the focus off; the fake DOM would keep it. */
  const focus = (line: FakeElement) => {
    const set = line.setAttribute.bind(line);
    line.setAttribute = (name, value) => {
      set(name, value);
      if (name === "hidden" && page.document.activeElement === line) {
        page.document.activeElement = page.document.body;
      }
    };
    line.focus();
  };
  /** The focus goes to the sentence the plan panel says now. */
  const focusOn = ({ role, said }: Outcome) => {
    const line = allElements(panel()).find(
      (element) =>
        element.getAttribute("role") === role && element.textContent === said
    );
    if (line === undefined) {
      throw new Error(`not said: ${said}`);
    }
    focus(line);
  };
  return {
    ...page,
    click,
    close,
    closeUnread,
    focus,
    focused,
    focusOn,
    give,
    panel,
    respond,
  };
}

/** Grants of different content, each sent by a panel that was then replaced, all unanswered. */
async function unanswered(...hours: string[]) {
  const commands = hours.map(() => pending());
  const page = await open(
    commands.flatMap((command) => [
      command.answer,
      unavailable(),
      json(detail()),
    ])
  );
  await hours.reduce(async (previous, each) => {
    await previous;
    await page.give(each);
    // a close with no certain answer offers the reread that remakes the panel
    await page.close();
    await page.click(RELOAD);
  }, Promise.resolve());
  const [first, second] = commands as [
    ReturnType<typeof pending>,
    ReturnType<typeof pending>,
  ];
  return { ...page, first, second };
}

const PAIRS: [string, Outcome, Outcome][] = [
  ["o sucesso e depois a recusa", SUCCESS, NO_PERMISSION],
  ["a recusa e depois o sucesso", NO_PERMISSION, SUCCESS],
];

describe.each(PAIRS)("o foco na frase esvaziada: %s", (_, before, after) => {
  it("com o atendimento fechado e não relido, vai para a frase nova", async () => {
    const page = await unanswered("48", "24");
    await page.closeUnread();
    await page.respond(page.first, before);
    page.focusOn(before);

    await page.respond(page.second, after);

    expect(page.focused()).toEqual({ role: after.role, said: after.said });
    expect(visibleText(page.panel())).not.toContain(before.said);
  });

  it("dita antes do fechamento, vai para a frase nova", async () => {
    // a third answer still to come keeps the panel whole
    const page = await unanswered("48", "24", "12");
    await page.respond(page.first, before);
    page.queue.push(closed(), unavailable());
    await page.close();
    page.focusOn(before);

    await page.respond(page.second, after);

    expect(page.focused()).toEqual({ role: after.role, said: after.said });
  });

  it("com outra resposta ainda por vir, vai para a frase nova", async () => {
    const page = await unanswered("48", "24", "12");
    await page.closeUnread();
    await page.respond(page.first, before);
    page.focusOn(before);

    await page.respond(page.second, after);

    expect(page.focused()).toEqual({ role: after.role, said: after.said });
  });

  it("com o atendimento aberto, vai para a frase nova", async () => {
    const page = await unanswered("48", "24");
    await page.respond(page.first, before);
    page.focusOn(before);

    await page.respond(page.second, after);

    expect(page.focused()).toEqual({ role: after.role, said: after.said });
  });

  it("a linha esvaziada não fica no painel mantido", async () => {
    const page = await unanswered("48", "24");
    await page.closeUnread();
    await page.respond(page.first, before);

    await page.respond(page.second, after);

    expect(seen(page.panel(), "p").map((line) => line.textContent)).toEqual([
      after.said,
    ]);
  });
});

describe("o foco na frase do sucesso de uma suspensão anterior", () => {
  it("vai para a recusa da última, dita na mesma linha", async () => {
    const earlier = pending();
    const last = pending();
    const page = await open(
      [
        report(),
        earlier.answer,
        unavailable(),
        json(detail()),
        report(),
        last.answer,
        unavailable(),
        json(detail()),
        report(),
      ],
      {
        ...OWNER,
        capabilities: [...OWNER.capabilities, "organization:suspend"],
      }
    );
    const suspend = async () => {
      await page.click("Suspender a loja");
      await page.click("Confirmar suspensão da loja");
      await page.close();
      await page.click(RELOAD);
    };
    await suspend();
    await suspend();
    // the success reads the store again
    page.queue.push(report());
    earlier.release(
      json({ changed: true, revokedLeases: 0, status: "suspended" })
    );
    await flush();
    const line = allElements(page.root).find(
      (element) =>
        element.getAttribute("role") === "status" &&
        element.textContent?.startsWith("Loja suspensa")
    );
    page.focus(line as FakeElement);

    last.release(NO_PERMISSION.reply());
    await flush();

    expect(page.focused()).toEqual({ role: "alert", said: FORBIDDEN });
  });
});

describe("o foco que não estava numa frase esvaziada", () => {
  it("a recusa depois de uma recusa usa a mesma linha, e o foco fica nela", async () => {
    const page = await unanswered("48", "24");
    await page.closeUnread();
    await page.respond(page.first, NO_PERMISSION);
    page.focusOn(NO_PERMISSION);
    const line = page.document.activeElement;

    await page.respond(page.second, INVALID);

    expect(page.document.activeElement).toBe(line);
    expect(page.focused()).toEqual({ role: "alert", said: REFUSED });
  });

  it("no aviso do fechamento, fica onde está", async () => {
    const page = await unanswered("48", "24");
    await page.closeUnread();
    await page.respond(page.first, SUCCESS);
    const notice = alertOf(page.root);
    notice?.focus();

    await page.respond(page.second, NO_PERMISSION);

    expect(page.document.activeElement).toBe(notice as FakeElement);
  });

  it("no botão de recarregar, fica onde está", async () => {
    const page = await unanswered("48", "24");
    await page.closeUnread();
    await page.respond(page.first, SUCCESS);
    const [reload] = seen(page.root, "button").filter(
      (button) => button.textContent === RELOAD
    );
    reload?.focus();

    await page.respond(page.second, NO_PERMISSION);

    expect(page.document.activeElement).toBe(reload as FakeElement);
  });

  it("numa frase atrasada de outro painel, que continua escrita, fica nela", async () => {
    const mark = pending();
    const grant = pending();
    const page = await open(
      [
        mark.answer,
        unavailable(),
        json(detail()),
        grant.answer,
        unavailable(),
        json(detail()),
      ],
      {
        ...OWNER,
        capabilities: [...OWNER.capabilities, "organization:classify"],
      }
    );
    await page.click("Marcar como loja interna do Polaris");
    await page.close();
    await page.click(RELOAD);
    await page.give("48");
    await page.close();
    await page.click(RELOAD);
    mark.release(json({ changed: true, internal: true }));
    await flush();
    const line = allElements(page.root).find(
      (element) =>
        element.getAttribute("role") === "status" &&
        element.textContent === MARKED
    );
    page.focus(line as FakeElement);

    await page.respond(grant, NO_PERMISSION);

    expect(visibleText(page.panel())).toContain(FORBIDDEN);
    expect(page.document.activeElement).toBe(line as FakeElement);
  });
});
