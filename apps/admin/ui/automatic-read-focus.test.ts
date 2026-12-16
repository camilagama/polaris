import { describe, expect, it } from "vitest";
import type { ScreenContext } from "./app";
import { PROBLEM_TEXT } from "./api";
import { allElements, byId, byTag, type FakeElement } from "./test-dom";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";

/**
 * The reads a screen starts by itself when it opens fail without taking the focus from what the operator is already
 * typing in; what the operator asked for (a search) still brings the focus to the problem.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};
const DOWN = () => json({ error: "unavailable" }, 503);

/** An answer the test lets go when the operator is already in the field. */
function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

const firstOf = (root: FakeElement, tag: string) => {
  const [element] = byTag(root, tag);
  if (element === undefined) {
    throw new Error(`no ${tag} on the screen`);
  }
  return element;
};

interface Screen {
  /** The control the operator is on while the read is out. */
  control: (root: FakeElement) => FakeElement;
  failure: (readAnswer: Answer) => {
    answers: Answer[];
    context: ScreenContext;
    entry?: Answer;
    who?: Answer;
  };
  name: string;
}

const SCREENS: Screen[] = [
  {
    control: (root) => byId(root, "busca"),
    failure: (readAnswer) => ({
      answers: [],
      context: screenContext({ screen: "lojas" }),
      entry: readAnswer,
    }),
    name: "the first page of the stores in Lojas",
  },
  {
    control: (root) => byId(root, "busca"),
    failure: (readAnswer) => ({
      answers: [readAnswer],
      context: screenContext({ screen: "inicio" }),
    }),
    name: "the count of what waits in Início",
  },
  {
    control: (root) => firstOf(root, "a"),
    failure: (readAnswer) => ({
      answers: [readAnswer, DOWN()],
      context: screenContext({ id: STORE, screen: "loja" }),
    }),
    name: "the open cases of the store in Loja",
  },
  {
    control: (root) => byId(root, "motivo"),
    failure: (readAnswer) => ({
      answers: [readAnswer],
      context: screenContext({ screen: "caso-novo", store: STORE }),
    }),
    name: "the name of the store in Novo atendimento",
  },
  {
    control: (root) => firstOf(root, "input"),
    failure: (readAnswer) => ({
      answers: [readAnswer],
      context: screenContext({ screen: "privacidade-novo", store: STORE }),
      who: json(PRIVACY),
    }),
    name: "the name of the store in Novo pedido de dados",
  },
];

async function mountWithHeldRead(screen: Screen) {
  const read = held();
  const setup = screen.failure(read.answer);
  const mounted = await mount(
    setup.answers,
    setup.who,
    undefined,
    setup.context,
    setup.entry
  );
  return { ...mounted, read };
}

describe("a read the screen starts by itself, when it fails", () => {
  it.each(SCREENS)(
    "keeps the focus on the field the operator is in: $name",
    async (screen) => {
      const { document, read, root } = await mountWithHeldRead(screen);
      const control = screen.control(root);
      control.focus();
      read.release(DOWN());
      await flush();
      expect(alertOf(root)?.textContent).toContain(PROBLEM_TEXT.unavailable);
      expect(alertOf(root)?.getAttribute("role")).toBe("alert");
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

  it("keeps the focus when the store the read looked for is not found", async () => {
    const read = held();
    const { document, root } = await mount(
      [read.answer],
      undefined,
      undefined,
      screenContext({ screen: "caso-novo", store: STORE })
    );
    const field = byId(root, "motivo");
    field.focus();
    read.release(json({ next: null, organizations: [] }));
    await flush();
    expect(alertOf(root)?.textContent).toBe("Esta loja não foi encontrada.");
    expect(document.activeElement).toBe(field);
  });
});

describe("a search the operator sends", () => {
  it("still takes the focus to the notice when it fails", async () => {
    const { document, root, search } = await mount([DOWN()]);
    const field = byId(root, "busca");
    field.focus();
    await search("loja");
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alert);
  });

  it("still takes the focus to the notice when the text is refused", async () => {
    const { document, root, search } = await mount([]);
    byId(root, "busca").focus();
    await search("loja\u0000");
    expect(document.activeElement).toBe(alertOf(root));
  });

  it("takes the focus to the notice when Carregar mais fails", async () => {
    const { document, root, search } = await mount([
      json({ next: "cursor", organizations: [summary({ id: "org-a" })] }),
      DOWN(),
    ]);
    await search("loja");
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
