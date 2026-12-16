import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  allElements,
  buttons,
  byId,
  byTag,
  type FakeElement,
} from "./test-dom";
import { alertOf, flush, json, mount, OWNER, screenContext } from "./test-page";

/**
 * The lists and the store state read by themselves when they open: if that read fails the notice is shown without
 * taking the focus from the field, link or button the operator is already on; what the operator asks for (a search,
 * Carregar mais) still brings the focus to the problem.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const ALL = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "organization:suspend",
    "operational_incident:read",
    "organization:legal_hold",
    "privacy_case:manage",
  ],
};
const DOWN = () => json({ error: "unavailable" }, 503);

function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

const controlOf = (root: FakeElement, tag: string) => {
  const [element] = byTag(root, tag);
  if (element === undefined) {
    throw new Error(`no ${tag} on the screen`);
  }
  return element;
};

const summaryOfCase = (id = CASE) => ({
  closedAt: null,
  id,
  kind: "support",
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId: STORE,
  organizationName: "Loja da Ana",
  reason: "Dono pediu ajuda com o estoque",
  status: "open",
});

const caseDetail = {
  audit: [],
  case: {
    ...summaryOfCase(),
    context: null,
    openedBy: OWNER.principal.id,
    resolution: null,
  },
  grants: [],
};

interface Screen {
  /** What the screen asks before the read that fails. */
  before: unknown[];
  /** The control the operator is on while the read is out. */
  control: (root: FakeElement) => FakeElement;
  name: string;
  screen: string;
}

const SCREENS: Screen[] = [
  {
    before: [],
    control: (root) => byId(root, "casos-loja"),
    name: "the cases in Atendimentos",
    screen: "casos",
  },
  {
    before: [],
    control: (root) => controlOf(root, "a"),
    name: "the privacy cases in Pedidos de dados",
    screen: "privacidade",
  },
  {
    before: [],
    control: (root) => controlOf(root, "button"),
    name: "the failures in Falhas de envio",
    screen: "incidentes",
  },
  {
    before: [],
    control: (root) => controlOf(root, "button"),
    name: "the holds in Lojas com trava legal",
    screen: "retencoes",
  },
  {
    before: [caseDetail],
    control: (root) => controlOf(root, "button"),
    name: "the state of the store in Atendimento",
    screen: "caso",
  },
];

async function mountWithHeldRead(screen: Screen) {
  const read = held();
  const context = screenContext({
    id: screen.screen === "caso" ? CASE : null,
    screen: screen.screen,
  });
  const mounted = await mount(
    [...screen.before.map((body) => json(body)), read.answer],
    json(ALL),
    undefined,
    context
  );
  return { ...mounted, read };
}

describe("a read the list or the store state starts when it opens, when it fails", () => {
  it.each(SCREENS)(
    "keeps the focus on the control the operator is on: $name",
    async (screen) => {
      const { document, read, root } = await mountWithHeldRead(screen);
      const control = screen.control(root);
      control.focus();
      read.release(DOWN());
      await flush();
      expect(alertOf(root)?.textContent).toContain(PROBLEM_TEXT.unavailable);
      expect(document.activeElement).toBe(control);
    }
  );

  it.each(SCREENS)(
    "takes the focus to the notice when nothing is focused: $name",
    async (screen) => {
      const { document, read, root } = await mountWithHeldRead(screen);
      document.activeElement = null;
      read.release(DOWN());
      await flush();
      const alert = alertOf(root);
      expect(alert?.textContent).toContain(PROBLEM_TEXT.unavailable);
      expect(document.activeElement).toBe(alert);
    }
  );
});

describe("a read the operator asks for in the cases", () => {
  it("takes the focus to the notice when the search fails", async () => {
    const { document, root } = await mount(
      [json({ cases: [], next: null }), DOWN()],
      json(ALL),
      undefined,
      screenContext({ screen: "casos" })
    );
    const field = byId(root, "casos-loja");
    field.focus();
    buttons(root, "Filtrar")[0]?.click();
    await flush();
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alert);
  });

  it("takes the focus to the notice when Carregar mais fails", async () => {
    const { document, root } = await mount(
      [json({ cases: [summaryOfCase()], next: "cursor-1" }), DOWN()],
      json(ALL),
      undefined,
      screenContext({ screen: "casos" })
    );
    const more = allElements(root).find(
      (element) => element.textContent === "Carregar mais"
    );
    more?.focus();
    more?.click();
    await flush();
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alert);
  });
});
