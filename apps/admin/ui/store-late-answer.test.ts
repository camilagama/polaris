import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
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
 * A suspension, reactivation or internal mark answered after its panel was replaced: the panel on screen says the
 * answer and shows the state that goes with it, and no command is sent again.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = "2026-10-28T15:07:00.000Z";
const RELOAD = "Recarregar o atendimento";
const REREAD = "Reler a situação";
const SUSPEND = "Suspender a loja";
const REACTIVATE = "Reativar a loja";
const MARK = "Marcar como loja interna do Polaris";
const UNMARK = "Desmarcar loja interna";
const SUSPENDED_SAID = "Loja suspensa às 12:07.";
const REACTIVATED_SAID = "Loja reativada às 12:07.";
const SUSPEND_UNKNOWN =
  "Não deu para confirmar se a loja foi suspensa. Releia a situação antes de tentar de novo.";
const REFUSED = "O atendimento não está mais aberto. Nada foi mudado.";
const MARKED = "A loja está marcada como interna e saiu do funil de ativação.";
const UNMARKED =
  "A loja não está marcada como interna e voltou ao funil de ativação.";
const MARK_UNKNOWN =
  "Não deu para confirmar se a marca foi gravada. Repetir é seguro: tente de novo.";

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
    reason: "Dono não acha um cliente",
    resolution: null,
    status: "open",
  },
  grants: [],
});

const state = (status: string) => json(diagnostics({ id: STORE, status }));
const unavailable = () => json({ error: "unavailable" }, 503);
const changed = (status: string) => json({ changed: true, status });
const marked = (internal: boolean) => json({ changed: true, internal });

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

async function open(answers: Answer[], status = "active") {
  const page = await mount(
    [json(detail()), state(status), ...answers],
    json(ALL),
    () => new Date(NOW),
    screenContext({ id: CASE, screen: "caso" })
  );
  const panel = (heading: string): FakeElement => {
    const found = allElements(page.root).find(
      (element) => element.getAttribute("aria-labelledby") === heading
    );
    if (found === undefined) {
      throw new Error(`no panel ${heading}`);
    }
    return found;
  };
  const click = async (text: string) => {
    const target = buttons(page.root, text).at(0);
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    target.focus();
    target.click();
    await flush();
  };
  const suspension = () => panel("loja-acoes-titulo");
  const internal = () => panel("loja-interna-titulo");
  const writes = () =>
    page.calls.filter(
      (call) => call.init.method === "POST" && !call.path.endsWith("/access")
    );
  const suspend = async () => {
    await click(SUSPEND);
    await click("Confirmar suspensão da loja");
  };
  const reactivate = async () => {
    await click(REACTIVATE);
    await click("Confirmar reativação da loja");
  };
  /** Giving an access reads the case again, which remakes every panel. */
  const giveAccess = async (status_ = "active") => {
    const before = suspension();
    page.queue.push(
      json({
        expiresAt: "2026-10-28T16:07:00.000Z",
        id: "0199d0d0-0000-7000-8000-0000000000a2",
      }),
      json(detail()),
      state(status_)
    );
    await click("Dar acesso aos clientes");
    await click("Revisar o acesso");
    await click("Confirmar acesso");
    expect(suspension()).not.toBe(before);
  };
  return {
    ...page,
    click,
    giveAccess,
    internal,
    reactivate,
    suspend,
    suspension,
    writes,
  };
}

describe("a suspension or reactivation answered on a replaced panel", () => {
  for (const operation of [
    {
      from: "active",
      gone: SUSPEND,
      name: "suspend",
      next: REACTIVATE,
      said: SUSPENDED_SAID,
      stateText: "Situação da loja: Suspensa.",
      to: "suspended",
    },
    {
      from: "suspended",
      gone: REACTIVATE,
      name: "reactivate",
      next: SUSPEND,
      said: REACTIVATED_SAID,
      stateText: "Situação da loja: Ativa.",
      to: "active",
    },
  ] as const) {
    it(`${operation.name}: the panel on screen says it and reads the state again`, async () => {
      const sent = pending();
      const page = await open([sent.answer], operation.from);
      await page[operation.name]();
      // read before the command landed
      await page.giveAccess(operation.from);
      expect(buttons(page.suspension(), operation.gone)).toHaveLength(1);
      const focused = page.document.activeElement;

      page.queue.push(state(operation.to));
      await sent.release(changed(operation.to));

      const text = visibleText(page.suspension());
      expect(text).toContain(operation.said);
      expect(text).toContain(operation.stateText);
      expect(buttons(page.suspension(), operation.gone)).toHaveLength(0);
      expect(buttons(page.suspension(), operation.next)).toHaveLength(1);
      expect(page.writes()).toHaveLength(1);
      expect(page.document.activeElement).toBe(focused);
    });
  }

  it("without a certain answer: says so and offers only to read the state", async () => {
    const sent = pending();
    const page = await open([sent.answer]);
    await page.suspend();
    await page.giveAccess();

    await sent.release(unavailable());

    const text = visibleText(page.suspension());
    expect(text).toContain(SUSPEND_UNKNOWN);
    expect(text).toContain("Situação da loja não confirmada.");
    expect(buttons(page.suspension(), SUSPEND)).toHaveLength(0);
    expect(buttons(page.suspension(), REREAD)).toHaveLength(1);
    expect(page.writes()).toHaveLength(1);
  });

  it("without a certain answer: a read still on its way does not bring the button back", async () => {
    const sent = pending();
    const read = pending();
    const page = await open([sent.answer]);
    await page.suspend();
    page.queue.push(
      json({
        expiresAt: "2026-10-28T16:07:00.000Z",
        id: "0199d0d0-0000-7000-8000-0000000000a2",
      }),
      json(detail()),
      read.answer
    );
    await page.click("Dar acesso aos clientes");
    await page.click("Revisar o acesso");
    await page.click("Confirmar acesso");

    await sent.release(unavailable());
    await read.release(state("active"));

    expect(buttons(page.suspension(), SUSPEND)).toHaveLength(0);
    expect(buttons(page.suspension(), REREAD)).toHaveLength(1);
  });

  it("refused: says the refusal and keeps the state", async () => {
    const sent = pending();
    const page = await open([sent.answer]);
    await page.suspend();
    await page.giveAccess();

    await sent.release(json({ error: "invalid" }, 400));

    expect(visibleText(page.suspension())).toContain(REFUSED);
    expect(buttons(page.suspension(), SUSPEND)).toHaveLength(1);
    expect(page.writes()).toHaveLength(1);
  });

  it("moves the focus to the answer when the new state takes the focused button away", async () => {
    const sent = pending();
    const page = await open([sent.answer]);
    await page.suspend();
    await page.giveAccess();
    buttons(page.suspension(), SUSPEND)[0]?.focus();

    page.queue.push(state("suspended"));
    await sent.release(changed("suspended"));

    expect(page.document.activeElement?.textContent).toBe(SUSPENDED_SAID);
  });

  it("is said again on the panel drawn by a read that was on its way", async () => {
    const sent = pending();
    const reread = pending();
    // the case is read for the access, and the answer arrives before it
    const page = await open([sent.answer]);
    await page.suspend();
    page.queue.push(
      json({
        expiresAt: "2026-10-28T16:07:00.000Z",
        id: "0199d0d0-0000-7000-8000-0000000000a2",
      }),
      reread.answer
    );
    await page.click("Dar acesso aos clientes");
    await page.click("Revisar o acesso");
    await page.click("Confirmar acesso");
    const before = page.suspension();
    page.queue.push(state("suspended"));
    await sent.release(changed("suspended"));
    expect(page.suspension()).toBe(before);

    page.queue.push(state("suspended"));
    await reread.release(json(detail()));

    expect(page.suspension()).not.toBe(before);
    expect(visibleText(page.suspension())).toContain(SUSPENDED_SAID);
    expect(buttons(page.suspension(), REACTIVATE)).toHaveLength(1);
    expect(page.writes()).toHaveLength(1);
  });

  it("says nothing once the panel on screen sent the next command", async () => {
    const first = pending();
    const second = pending();
    const page = await open([first.answer]);
    await page.suspend();
    await page.giveAccess();
    page.queue.push(second.answer);
    await page.suspend();

    await first.release(unavailable());

    expect(visibleText(page.suspension())).not.toContain(SUSPEND_UNKNOWN);
    page.queue.push(state("suspended"));
    await second.release(changed("suspended"));
    expect(visibleText(page.suspension())).not.toContain(SUSPEND_UNKNOWN);
    expect(buttons(page.suspension(), REACTIVATE)).toHaveLength(1);
    expect(page.writes()).toHaveLength(2);
  });

  it("leaves the screen as soon as the next command is sent", async () => {
    const sent = pending();
    const page = await open([sent.answer]);
    await page.suspend();
    await page.giveAccess();
    await sent.release(json({ error: "invalid" }, 400));
    expect(visibleText(page.suspension())).toContain(REFUSED);

    page.queue.push(pending().answer);
    await page.suspend();

    expect(visibleText(page.suspension())).not.toContain(REFUSED);
  });
});

describe("what else a late suspension answer does", () => {
  it("is still said when it succeeded and the next command is unanswered", async () => {
    const first = pending();
    const page = await open([first.answer]);
    await page.suspend();
    await page.giveAccess();
    page.queue.push(pending().answer);
    await page.suspend();

    page.queue.push(state("suspended"));
    await first.release(changed("suspended"));

    expect(visibleText(page.suspension())).toContain(SUSPENDED_SAID);
    expect(buttons(page.suspension(), REACTIVATE)).toHaveLength(1);
    expect(page.writes()).toHaveLength(2);
  });

  /** The answer arrives while the case is read for the access; the next panel is drawn afterwards. */
  const answeredBeforeTheNextPanel = async (answer: Response) => {
    const sent = pending();
    const reread = pending();
    const page = await open([sent.answer]);
    await page.suspend();
    page.queue.push(
      json({
        expiresAt: "2026-10-28T16:07:00.000Z",
        id: "0199d0d0-0000-7000-8000-0000000000a2",
      }),
      reread.answer
    );
    await page.click("Dar acesso aos clientes");
    await page.click("Revisar o acesso");
    await page.click("Confirmar acesso");
    await sent.release(answer);
    const reads = () =>
      page.calls.filter((call) => call.path.endsWith("/diagnostics")).length;
    return { page, reads, reread };
  };

  it("without a certain answer, the next panel reads nothing by itself", async () => {
    const { page, reads, reread } = await answeredBeforeTheNextPanel(
      unavailable()
    );
    const before = reads();

    await reread.release(json(detail()));

    expect(reads()).toBe(before);
    expect(visibleText(page.suspension())).toContain(SUSPEND_UNKNOWN);
    expect(buttons(page.suspension(), REREAD)).toHaveLength(1);
  });

  it("refused, the next panel says it and reads the state once", async () => {
    const { page, reads, reread } = await answeredBeforeTheNextPanel(
      json({ error: "invalid" }, 400)
    );
    const before = reads();
    page.queue.push(state("active"));

    await reread.release(json(detail()));

    expect(reads()).toBe(before + 1);
    expect(visibleText(page.suspension())).toContain(REFUSED);
    expect(buttons(page.suspension(), SUSPEND)).toHaveLength(1);
  });

  it("moves the focus from the alert of a failed read that the new read hides", async () => {
    const sent = pending();
    const page = await open([sent.answer]);
    await page.suspend();
    page.queue.push(
      json({
        expiresAt: "2026-10-28T16:07:00.000Z",
        id: "0199d0d0-0000-7000-8000-0000000000a2",
      }),
      json(detail()),
      unavailable()
    );
    await page.click("Dar acesso aos clientes");
    await page.click("Revisar o acesso");
    await page.click("Confirmar acesso");
    const alert = alertOf(page.suspension());
    alert?.focus();
    expect(page.document.activeElement).toBe(alert);

    page.queue.push(state("suspended"));
    await sent.release(changed("suspended"));

    expect(page.document.activeElement?.textContent).toBe(SUSPENDED_SAID);
  });
});

describe("an earlier success and the next command", () => {
  /** A suspension sent, its panel replaced, and a second command sent by the panel on screen; both unanswered. */
  const sentTwice = async (next: "reactivate" | "suspend") => {
    const first = pending();
    const second = pending();
    const page = await open([first.answer]);
    await page.suspend();
    // the reactivation is only offered once the store is read as suspended
    await page.giveAccess(next === "suspend" ? "active" : "suspended");
    page.queue.push(second.answer);
    await page[next]();
    expect(page.writes()).toHaveLength(2);
    return { first, page, second };
  };
  const said = (page: Awaited<ReturnType<typeof open>>) =>
    visibleText(page.suspension());

  it("is left alone when the same command then gets no certain answer", async () => {
    const { first, page, second } = await sentTwice("suspend");
    page.queue.push(state("suspended"));
    await first.release(changed("suspended"));
    page.queue.push(state("suspended"));
    await second.release(unavailable());

    expect(said(page).split(SUSPENDED_SAID)).toHaveLength(2);
    expect(said(page)).not.toContain(SUSPEND_UNKNOWN);
    expect(said(page)).toContain("Situação da loja: Suspensa.");
    expect(buttons(page.suspension(), REACTIVATE)).toHaveLength(1);
    expect(buttons(page.suspension(), REREAD)).toHaveLength(0);
    expect(page.writes()).toHaveLength(2);
  });

  it("takes away the doubt the same command had already said", async () => {
    const { first, page, second } = await sentTwice("suspend");
    await second.release(unavailable());
    expect(page.document.activeElement?.textContent).toBe(SUSPEND_UNKNOWN);
    page.queue.push(state("suspended"));
    await first.release(changed("suspended"));

    expect(said(page)).toContain(SUSPENDED_SAID);
    expect(said(page)).not.toContain(SUSPEND_UNKNOWN);
    expect(said(page)).toContain("Situação da loja: Suspensa.");
    expect(page.document.activeElement?.textContent).toBe(SUSPENDED_SAID);
  });

  it("does not come after the success of the command sent later: only the state is read", async () => {
    const { first, page, second } = await sentTwice("reactivate");
    page.queue.push(state("active"));
    await second.release(changed("active"));
    page.queue.push(state("active"));
    await first.release(changed("suspended"));

    expect(said(page)).toContain(REACTIVATED_SAID);
    expect(said(page)).not.toContain(SUSPENDED_SAID);
    expect(said(page)).toContain("Situação da loja: Ativa.");
    expect(page.queue).toHaveLength(0);
  });

  it("keeps the focus on the state when it reads it without saying anything", async () => {
    const { first, page, second } = await sentTwice("reactivate");
    page.queue.push(state("active"));
    await second.release(changed("active"));
    buttons(page.suspension(), SUSPEND)[0]?.focus();
    page.queue.push(state("active"));
    await first.release(changed("suspended"));

    expect(page.document.activeElement?.textContent).toBe(
      "Situação da loja: Ativa. Lida às 12:07."
    );
  });

  it("leaves the screen when the command sent later succeeds", async () => {
    const { first, page, second } = await sentTwice("reactivate");
    page.queue.push(state("suspended"));
    await first.release(changed("suspended"));
    expect(said(page)).toContain(SUSPENDED_SAID);
    page.queue.push(state("active"));
    await second.release(changed("active"));

    expect(said(page)).toContain(REACTIVATED_SAID);
    expect(said(page)).not.toContain(SUSPENDED_SAID);
  });

  it("gives way to the doubt about the opposite command", async () => {
    const { first, page, second } = await sentTwice("reactivate");
    page.queue.push(state("suspended"));
    await first.release(changed("suspended"));
    await second.release(unavailable());

    expect(said(page)).not.toContain(SUSPENDED_SAID);
    expect(said(page)).toContain("se a loja foi reativada");
    expect(buttons(page.suspension(), REREAD)).toHaveLength(1);
  });

  it("is not said after the doubt about the opposite command: only the state is read", async () => {
    const { first, page, second } = await sentTwice("reactivate");
    await second.release(unavailable());
    page.queue.push(state("suspended"));
    await first.release(changed("suspended"));

    expect(said(page)).not.toContain(SUSPENDED_SAID);
    expect(said(page)).toContain("se a loja foi reativada");
    expect(said(page)).toContain("Situação da loja: Suspensa.");
  });

  it("an older success does not take the place of a later one already heard", async () => {
    const { first, page, second } = await sentTwice("reactivate");
    await page.giveAccess("active");
    const third = pending();
    page.queue.push(third.answer);
    await page.suspend();
    page.queue.push(state("active"));
    await second.release(changed("active"));
    page.queue.push(state("active"));
    await first.release(changed("suspended"));

    expect(said(page)).toContain(REACTIVATED_SAID);
    expect(said(page)).not.toContain(SUSPENDED_SAID);

    await third.release(unavailable());

    expect(said(page)).toContain(SUSPEND_UNKNOWN);
    expect(said(page)).not.toContain(SUSPENDED_SAID);
    expect(buttons(page.suspension(), REREAD)).toHaveLength(1);
    expect(page.writes()).toHaveLength(3);
  });

  it("gives the focus to Reler a situação when the read it asks without a sentence fails", async () => {
    const { first, page, second } = await sentTwice("reactivate");
    page.queue.push(state("active"));
    await second.release(changed("active"));
    buttons(page.suspension(), SUSPEND)[0]?.focus();
    page.queue.push(unavailable());
    await first.release(changed("suspended"));

    expect(page.document.activeElement?.textContent).toBe(REREAD);
  });

  it("does not stand in for the doubt about a command sent after the next ones", async () => {
    const { first, page, second } = await sentTwice("suspend");
    page.queue.push(state("suspended"));
    await first.release(changed("suspended"));
    page.queue.push(state("suspended"));
    await second.release(changed("suspended"));
    page.queue.push(changed("active"), state("active"));
    await page.reactivate();
    page.queue.push(unavailable());
    await page.suspend();

    expect(said(page)).toContain(SUSPEND_UNKNOWN);
    expect(said(page)).not.toContain(SUSPENDED_SAID);
    expect(buttons(page.suspension(), REREAD)).toHaveLength(1);
    expect(page.writes()).toHaveLength(4);
  });

  it("is said on the panel drawn after the same command lost its answer on a replaced one", async () => {
    const { first, page, second } = await sentTwice("suspend");
    page.queue.push(state("suspended"));
    await first.release(changed("suspended"));
    await page.giveAccess("suspended");
    page.queue.push(state("suspended"));
    await second.release(unavailable());

    expect(said(page)).toContain(SUSPENDED_SAID);
    expect(said(page)).not.toContain(SUSPEND_UNKNOWN);
    expect(buttons(page.suspension(), REACTIVATE)).toHaveLength(1);
  });
});

describe("an internal mark answered on a replaced panel", () => {
  const mark = async (answer: Answer) => {
    const page = await open([answer]);
    await page.click(MARK);
    await page.giveAccess();
    return page;
  };

  it("says it and shows the mark the server answered", async () => {
    const sent = pending();
    const page = await mark(sent.answer);

    await sent.release(marked(true));

    const text = visibleText(page.internal());
    expect(text).toContain(MARKED);
    expect(text).toContain("Esta loja está marcada como interna.");
    expect(buttons(page.internal(), MARK)).toHaveLength(0);
    expect(buttons(page.internal(), UNMARK)).toHaveLength(1);
    expect(page.writes()).toHaveLength(1);
  });

  it("moves the focus to the answer when the mark takes the focused button away", async () => {
    const sent = pending();
    const page = await mark(sent.answer);
    buttons(page.internal(), MARK)[0]?.focus();

    await sent.release(marked(true));

    expect(page.document.activeElement?.textContent).toBe(MARKED);
  });

  it("without a certain answer: says so and keeps both ways", async () => {
    const sent = pending();
    const page = await mark(sent.answer);

    await sent.release(unavailable());

    expect(visibleText(page.internal())).toContain(MARK_UNKNOWN);
    expect(buttons(page.internal(), MARK)).toHaveLength(1);
    expect(buttons(page.internal(), UNMARK)).toHaveLength(1);
  });

  it("takes its sentence off as soon as the next mark is sent", async () => {
    const sent = pending();
    const page = await mark(sent.answer);
    await sent.release(marked(true));
    expect(visibleText(page.internal())).toContain(MARKED);

    page.queue.push(marked(false));
    await page.click(UNMARK);

    const text = visibleText(page.internal());
    expect(text).toContain(UNMARKED);
    expect(text).not.toContain(MARKED);
  });

  it("does not put an older mark over a newer one", async () => {
    const first = pending();
    const page = await mark(first.answer);
    page.queue.push(marked(false));
    await page.click(UNMARK);

    await first.release(marked(true));

    const text = visibleText(page.internal());
    expect(text).toContain("Esta loja não está marcada como interna.");
    expect(text).not.toContain(MARKED);
  });
});

describe("after a confirmed close whose read fails", () => {
  it("the panel on screen keeps the answer of a command sent by the one before", async () => {
    const sent = pending();
    const page = await open([sent.answer]);
    await page.suspend();
    await page.giveAccess();
    page.queue.push(
      json({ changed: true, id: CASE, status: "closed" }),
      unavailable()
    );
    await page.click("Fechar atendimento");
    await page.click("Revisar o fechamento");
    await page.click("Confirmar o fechamento do atendimento");

    page.queue.push(state("suspended"));
    await sent.release(changed("suspended"));

    const kept = page.suspension();
    expect(kept.hasAttribute("hidden")).toBe(false);
    expect(visibleText(kept)).toContain(SUSPENDED_SAID);
    expect(visibleText(kept)).not.toContain(SUSPEND);
    expect(visibleText(kept)).not.toContain(REACTIVATE);
    expect(buttons(page.root, RELOAD)).not.toHaveLength(0);
  });
});

describe("after a confirmed close, a last answer that says nothing", () => {
  const PANELS = [
    {
      followUps: () => [state("suspended")],
      name: "suspension",
      panel: "suspension",
      reply: () => changed("suspended"),
      said: SUSPENDED_SAID,
      send: (page: Awaited<ReturnType<typeof open>>) => page.suspend(),
      still: REACTIVATE,
      title: "Suspender ou reativar a loja",
    },
    {
      followUps: () => [],
      name: "internal mark",
      panel: "internal",
      reply: () => marked(true),
      said: MARKED,
      send: (page: Awaited<ReturnType<typeof open>>) => page.click(MARK),
      still: UNMARK,
      title: "Loja interna",
    },
  ] as const;

  /**
   * A command left unanswered by a replaced panel, the same one answered on the panel on screen, and the case closed
   * with a read that fails. With `remade`, another access drops the sentence with the panel that said it.
   */
  const closedOwingTheFirst = async (
    target: (typeof PANELS)[number],
    remade: boolean
  ) => {
    const first = pending();
    const page = await open([first.answer]);
    await target.send(page);
    await page.giveAccess();
    page.queue.push(target.reply(), ...target.followUps());
    await target.send(page);
    if (remade) {
      await page.giveAccess(
        target.panel === "suspension" ? "suspended" : "active"
      );
    }
    page.queue.push(
      json({ changed: true, id: CASE, status: "closed" }),
      unavailable()
    );
    await page.click("Fechar atendimento");
    await page.click("Revisar o fechamento");
    await page.click("Confirmar o fechamento do atendimento");
    const answerFirst = async () => {
      page.queue.push(...target.followUps());
      await first.release(target.reply());
    };
    return { answerFirst, page };
  };

  const seenButtons = (root: FakeElement): string[] => {
    if (root.hasAttribute("hidden")) {
      return [];
    }
    return [
      ...(root.tagName === "button" ? [root.textContent] : []),
      ...root.children.flatMap(seenButtons),
    ];
  };

  for (const target of PANELS) {
    it(`${target.name}: keeps the title and the sentence said before the close`, async () => {
      const { answerFirst, page } = await closedOwingTheFirst(target, false);
      buttons(page[target.panel](), target.still)[0]?.focus();

      await answerFirst();

      expect(visibleText(page[target.panel]())).toBe(
        `${target.title}${target.said}`
      );
      expect(seenButtons(page[target.panel]())).toEqual([]);
      expect(page.document.activeElement?.textContent).toBe(target.said);
    });

    it(`${target.name}: keeps only the title when no sentence is on screen`, async () => {
      const { answerFirst, page } = await closedOwingTheFirst(target, true);
      buttons(page[target.panel](), target.still)[0]?.focus();

      await answerFirst();

      expect(visibleText(page[target.panel]())).toBe(target.title);
      expect(seenButtons(page[target.panel]())).toEqual([]);
      expect(page.document.activeElement?.textContent).toBe(
        "Dados do atendimento"
      );
    });
  }
});
