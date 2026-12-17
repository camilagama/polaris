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
  accessRedirect,
  alertOf,
  type Call,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { PrivacyCaseDetail, SupportCaseDetail } from "./types";

/**
 * "Recarregar o atendimento" on the two case screens: when the first read fails and no case was drawn, the operator
 * can read again without reloading the page. The button waits for the answer without leaving, never shows for a
 * failure that reading again does not fix, and a read the operator asked for moves the focus (to the title when it
 * works, to the notice when it fails again). With the case on the screen the only such button is the one of the
 * review after an action.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const OPENED_AT = "2026-10-28T13:05:00.000Z";
const LABEL = "Recarregar o atendimento";
const DOWN = () => json({ error: "unavailable" }, 503);
const OFFLINE = new TypeError("offline");
const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const supportDetail = (): SupportCaseDetail => ({
  audit: [],
  case: {
    closedAt: null,
    context: null,
    id: CASE,
    kind: "support",
    openedAt: OPENED_AT,
    openedBy: OWNER.principal.id,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu ajuda com o estoque",
    resolution: null,
    status: "open",
  },
  grants: [],
});

const privacyDetail = (): PrivacyCaseDetail => ({
  actions: [],
  audit: [],
  case: {
    closedAt: null,
    id: CASE,
    openedAt: OPENED_AT,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    resolution: null,
    status: "open",
  },
  privacy: {
    channel: "email",
    decision: null,
    decisionNote: null,
    decisionReason: null,
    dueAt: "2026-11-14T15:00:00.000Z",
    identityMethod: null,
    identityStatus: null,
    note: "Pedido pelo e-mail de suporte",
    overdue: false,
    polarisRole: null,
    receivedAt: OPENED_AT,
    requesterKind: "data_subject",
    requestType: "deletion",
    resolvedAt: null,
    scopeCategories: null,
    stage: "requested",
    subjectReference: null,
  },
});

function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

interface Screen {
  /** Closes the loop of an action that went through and whose read afterwards fails. */
  act: (root: FakeElement) => Promise<void>;
  actionAnswer: () => Response;
  detail: () => unknown;
  drawn: string;
  name: string;
  path: string;
  screen: "caso" | "privacidade-caso";
  title: string;
  who: Response;
}

const click = async (root: FakeElement, text: string) => {
  buttons(root, text)[0]?.click();
  await flush();
};

const SCREENS: Screen[] = [
  {
    act: async (root) => {
      await click(root, "Fechar atendimento");
      await click(root, "Revisar o fechamento");
      await click(root, "Confirmar o fechamento do atendimento");
    },
    actionAnswer: () => json({ changed: true, id: CASE, status: "closed" }),
    detail: supportDetail,
    drawn: "O que foi feito neste atendimento",
    name: "Atendimento",
    path: `/api/support-cases/${CASE}`,
    screen: "caso",
    title: "caso-titulo",
    who: json(OWNER),
  },
  {
    act: async (root) => {
      for (const [id, value] of [
        ["etapa-identity-status", "verified"],
        ["etapa-identity-metodo", "email_ownership"],
      ] as const) {
        const field = byId(root, id);
        field.value = value;
        field.dispatch("change");
      }
      await click(root, "Revisar identidade");
      await click(root, "Registrar identidade");
    },
    actionAnswer: () => json({ id: CASE, stage: "identity_checked" }),
    detail: privacyDetail,
    drawn: "Etapas do atendimento",
    name: "Pedido de dados",
    path: `/api/privacy-cases/${CASE}`,
    screen: "privacidade-caso",
    title: "privacidade-caso-titulo",
    who: json(PRIVACY),
  },
];

function open(screen: Screen, answers: Answer[], id: string | null = CASE) {
  return mount(
    answers,
    screen.who,
    undefined,
    screenContext({ id, screen: screen.screen })
  );
}

const reads = (screen: Screen, calls: Call[]) =>
  calls.filter((call) => call.path === screen.path);

const visibleReloads = (root: FakeElement) =>
  buttons(root, LABEL).filter((button) => !button.hasAttribute("hidden"));

describe.each(SCREENS)("$name: Recarregar o atendimento", (screen) => {
  it("shows after the notice when the first read fails without network, and reads once more by the button", async () => {
    const { calls, document, root } = await open(screen, [
      OFFLINE,
      json(screen.detail()),
    ]);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(visibleText(root)).not.toContain(screen.drawn);
    const [button] = visibleReloads(root);
    expect(button?.getAttribute("class")).toBe("secondary");
    const area = button?.parent;
    expect(area?.children.map((child) => child.getAttribute("class"))).toEqual([
      null,
      "notice",
      "secondary",
      screen.screen === "caso" ? "case" : "case privacy-case",
    ]);
    button?.click();
    await flush();
    expect(reads(screen, calls)).toHaveLength(2);
    expect(reads(screen, calls)[1]?.init.method).toBe("GET");
    expect(visibleText(root)).toContain(screen.drawn);
    expect(buttons(root, LABEL)).toHaveLength(0);
    expect(alertOf(root)).toBeUndefined();
    expect(document.activeElement).toBe(byId(root, screen.title));
  });

  it("stays, with the focus on the notice, when the second read fails too", async () => {
    const { calls, document, root } = await open(screen, [
      DOWN(),
      DOWN(),
      json(screen.detail()),
    ]);
    visibleReloads(root)[0]?.click();
    await flush();
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alertOf(root));
    expect(visibleReloads(root)).toHaveLength(1);
    expect(visibleReloads(root)[0]?.getAttribute("aria-disabled")).toBe(
      "false"
    );
    visibleReloads(root)[0]?.click();
    await flush();
    expect(reads(screen, calls)).toHaveLength(3);
    expect(visibleText(root)).toContain(screen.drawn);
  });

  it("stays on the page while reading and a second tap reads nothing", async () => {
    const second = held();
    const { calls, root } = await open(screen, [DOWN(), second.answer]);
    const [button] = visibleReloads(root);
    button?.click();
    await flush();
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    expect(visibleReloads(root)[0]).toBe(button);
    button?.click();
    button?.click();
    await flush();
    expect(reads(screen, calls)).toHaveLength(2);
    second.release(json(screen.detail()));
    await flush();
    expect(reads(screen, calls)).toHaveLength(2);
    expect(visibleText(root)).toContain(screen.drawn);
    expect(buttons(root, LABEL)).toHaveLength(0);
  });

  it("shows for an answer in an unexpected format", async () => {
    const { root } = await open(screen, [json({ unexpected: true })]);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(visibleReloads(root)).toHaveLength(1);
  });

  it.each([
    [
      "not_found",
      json({ error: "not_found" }, 404),
      "Este atendimento não foi encontrado.",
    ],
    ["forbidden", json({ error: "forbidden" }, 403), PROBLEM_TEXT.forbidden],
    ["session", accessRedirect(), PROBLEM_TEXT.session],
  ])("does not show for %s", async (_name, answer, text) => {
    const { root } = await open(screen, [answer]);
    expect(alertOf(root)?.textContent).toBe(text);
    expect(buttons(root, LABEL)).toHaveLength(0);
  });

  it("does not show without an ID in the page, and reads nothing", async () => {
    const { calls, root } = await open(screen, [], null);
    expect(alertOf(root)?.textContent).toBe(
      "Este atendimento não foi encontrado."
    );
    expect(buttons(root, LABEL)).toHaveLength(0);
    expect(reads(screen, calls)).toHaveLength(0);
  });

  it("takes the button away when the read it asked for ends in a failure that reading does not fix", async () => {
    const { root } = await open(screen, [
      DOWN(),
      json({ error: "not_found" }, 404),
    ]);
    visibleReloads(root)[0]?.click();
    await flush();
    expect(alertOf(root)?.textContent).toBe(
      "Este atendimento não foi encontrado."
    );
    expect(buttons(root, LABEL)).toHaveLength(0);
  });

  it("adds no button of its own when the read after an action fails with the case on the screen", async () => {
    const { calls, root } = await open(screen, [
      json(screen.detail()),
      screen.actionAnswer(),
      DOWN(),
    ]);
    expect(buttons(root, LABEL)).toHaveLength(0);
    await screen.act(root);
    expect(reads(screen, calls)).toHaveLength(2);
    const shown = visibleReloads(root);
    expect(shown).toHaveLength(1);
    const around = allElements(root).filter(
      (element) =>
        element.getAttribute("class") === "area" &&
        element.children.includes(shown[0] as FakeElement)
    );
    expect(around).toHaveLength(0);
    expect(visibleText(root)).toContain(screen.drawn);
  });
});

describe.each(SCREENS)("$name: a leitura que ninguém pediu", (screen) => {
  it("does not move the focus when the first read works", async () => {
    const { document, root } = await open(screen, [json(screen.detail())]);

    expect(visibleText(root)).toContain(screen.drawn);
    expect(document.activeElement).toBeNull();
  });

  it("does not take the focus to the title when the first read fails", async () => {
    const { document, root } = await open(screen, [DOWN()]);

    expect(alertOf(root)).toBeDefined();
    expect(document.activeElement).not.toBe(byId(root, screen.title));
  });

  it("does not move the focus to the title when the read after an action works", async () => {
    const { calls, document, root } = await open(screen, [
      json(screen.detail()),
      screen.actionAnswer(),
      json(screen.detail()),
    ]);

    await screen.act(root);

    expect(reads(screen, calls)).toHaveLength(2);
    expect(document.activeElement).not.toBe(byId(root, screen.title));
  });
});

describe("Pedido de dados: Recarregar o atendimento ao sair da página", () => {
  it("takes the button away on pagehide, and a page restored from the cache does not show it again", async () => {
    const [, privacy] = SCREENS as [Screen, Screen];
    const { document, root } = await open(privacy, [DOWN()]);
    expect(visibleReloads(root)).toHaveLength(1);
    document.defaultView.dispatch("pagehide");
    expect(buttons(root, LABEL)).toHaveLength(0);
  });

  it.each([
    ["a case", () => json(privacyDetail())],
    ["a failure", DOWN],
  ])(
    "draws nothing and shows no button when the read the button asked for answers late with %s",
    async (_name, late) => {
      const [, privacy] = SCREENS as [Screen, Screen];
      const second = held();
      const { document, root } = await open(privacy, [DOWN(), second.answer]);
      visibleReloads(root)[0]?.click();
      await flush();
      expect(visibleReloads(root)).toHaveLength(1);

      document.defaultView.dispatch("pagehide");
      second.release(late());
      await flush();

      expect(buttons(root, LABEL)).toHaveLength(0);
      expect(visibleText(root)).not.toContain(privacy.drawn);
      expect(visibleText(root)).not.toContain("Loja da Ana");
      expect(alertOf(root)).toBeUndefined();
    }
  );

  it.each([
    ["a case", () => json(privacyDetail())],
    ["a failure", DOWN],
  ])(
    "draws nothing and shows no button when the first read answers late with %s",
    async (_name, late) => {
      const [, privacy] = SCREENS as [Screen, Screen];
      const first = held();
      const { document, root } = await open(privacy, [first.answer]);

      document.defaultView.dispatch("pagehide");
      first.release(late());
      await flush();

      expect(buttons(root, LABEL)).toHaveLength(0);
      expect(visibleText(root)).not.toContain(privacy.drawn);
      expect(visibleText(root)).not.toContain("Loja da Ana");
      expect(alertOf(root)).toBeUndefined();
    }
  );
});
