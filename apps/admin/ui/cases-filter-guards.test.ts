import { describe, expect, it } from "vitest";
import {
  buttons,
  byId,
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
  summary,
} from "./test-page";
import type { SupportCaseSummary } from "./types";

/**
 * The list of cases: what the store filter accepts and sends, one request per action, and what of one search is left
 * on the screen by the next.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const OTHER_STORE = "0199a0a0-0000-7000-8000-0000000000a2";
const NO_DIAGNOSE = {
  ...OWNER,
  capabilities: ["platform:read", "support_case:manage"],
};

function caseOf(
  overrides: Partial<SupportCaseSummary> = {}
): SupportCaseSummary {
  return {
    closedAt: null,
    id: "0199a0a0-0000-7000-8000-00000000c0de",
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu ajuda",
    status: "open",
    ...overrides,
  };
}

const casesPage = (
  cases: SupportCaseSummary[] = [],
  next: string | null = null
) => json({ cases, next });

const stores = (names: string[], next: string | null = null) =>
  json({
    next,
    organizations: names.map((name, index) =>
      summary({ id: index === 0 ? STORE : OTHER_STORE, name })
    ),
  });

const list = (
  answers: Answer[],
  context: { store?: string | null } = {},
  who?: Answer
) =>
  mount(
    answers,
    who,
    undefined,
    screenContext({ screen: "casos", ...context })
  );

const click = async (root: FakeElement, text: string) => {
  const [button] = buttons(root, text);
  if (button === undefined) {
    throw new Error(`no button "${text}"`);
  }
  button.click();
  await flush();
};

const filterBy = async (root: FakeElement, typed: string) => {
  byId(root, "casos-loja").value = typed;
  await click(root, "Filtrar");
};

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

const picks = (root: FakeElement) =>
  byTag(root, "button").filter((button) =>
    button.textContent.startsWith("Escolher ")
  );

describe("what a row and the field say", () => {
  it("does not call a status it does not know open", async () => {
    const { root } = await list([
      casesPage([caseOf({ status: "archived" as never })]),
    ]);

    expect(visibleText(root)).toContain("estado desconhecido: archived");
  });

  it("limits the store's name to what the server takes", async () => {
    const { root } = await list([casesPage()]);

    expect(byId(root, "casos-loja").getAttribute("maxlength")).toBe("100");
  });

  it("puts the store of the address in the ID field", async () => {
    const { root } = await list(
      [casesPage()],
      { store: STORE },
      json(NO_DIAGNOSE)
    );

    expect(byId(root, "casos-loja").value).toBe(STORE);
  });

  it.each([
    [
      "name",
      undefined,
      "O filtro não foi aceito. Escolha a loja de novo pelo nome.",
    ],
    [
      "ID",
      json(NO_DIAGNOSE),
      "O filtro não foi aceito: use o ID da loja, até 128 caracteres.",
    ],
  ])("says the filter was refused when it is by %s", async (_by, who, said) => {
    const { root } = await list([json({}, 400)], { store: STORE }, who);

    expect(alertOf(root)?.textContent).toBe(said);
  });

  it("accepts a store name of exactly 100 characters", async () => {
    const { calls, root } = await list([casesPage(), stores([])]);

    await filterBy(root, "a".repeat(100));

    expect(calls.at(-1)?.path.startsWith("/api/organizations?")).toBe(true);
  });
});

describe("the choices of stores", () => {
  it("puts the focus on the first and says when there are more", async () => {
    const { document, root } = await list([
      casesPage(),
      stores(["Loja da Ana", "Loja da Bia"], "cursor-1"),
    ]);

    await filterBy(root, "Loja");

    expect(document.activeElement).toBe(picks(root)[0] ?? null);
    expect(visibleText(root)).toContain(
      "2 lojas com esse nome. Escolha uma. Há mais: escreva mais letras do nome."
    );
  });

  it("goes away when the list of every store is asked for instead", async () => {
    const { root } = await list([
      casesPage(),
      stores(["Loja da Ana", "Loja da Bia"]),
      casesPage(),
    ]);
    await filterBy(root, "Loja");
    expect(visibleText(root)).toContain("Escolher Loja da Ana");

    await filterBy(root, "");

    expect(visibleText(root)).not.toContain("Escolher Loja da Ana");
  });

  it("is not taken while the next page is on its way", async () => {
    const more = pending();
    const { calls, root } = await list([
      casesPage([caseOf()], "cursor-1"),
      stores(["Loja da Ana", "Loja da Bia"]),
      more.answer,
    ]);
    await filterBy(root, "Loja");
    await click(root, "Carregar mais");
    const asked = calls.length;

    await click(root, "Escolher Loja da Ana");

    expect(calls).toHaveLength(asked);
  });
});

describe("one request for each action", () => {
  it("asks once when Filtrar is touched twice", async () => {
    const slow = pending();
    const { calls, root } = await list([casesPage(), slow.answer]);
    const before = calls.length;

    await filterBy(root, "");
    await click(root, "Filtrar");

    expect(calls).toHaveLength(before + 1);
  });

  it("asks once when Carregar mais is touched twice", async () => {
    const slow = pending();
    const { calls, root } = await list([
      casesPage([caseOf()], "cursor-1"),
      slow.answer,
    ]);
    const before = calls.length;

    await click(root, "Carregar mais");
    await click(root, "Carregar mais");

    expect(calls).toHaveLength(before + 1);
  });
});

describe("what a new filter leaves on the screen", () => {
  it("takes away the next step of an empty list once there are cases", async () => {
    const { root } = await list([casesPage(), casesPage([caseOf()])]);
    expect(visibleText(root)).toContain("Para mexer em uma loja");

    await filterBy(root, "");

    expect(visibleText(root)).not.toContain("Para mexer em uma loja");
  });

  it("keeps the store chosen when the name of the one before arrives late", async () => {
    const lateName = pending();
    const { root } = await list(
      [
        casesPage(),
        lateName.answer,
        stores(["Loja Nova"]),
        casesPage([caseOf({ organizationName: "Loja Nova" })]),
      ],
      { store: OTHER_STORE }
    );
    await filterBy(root, "Loja Nova");

    lateName.release(
      json({
        next: null,
        organizations: [summary({ id: OTHER_STORE, name: "Loja Antiga" })],
      })
    );
    await flush();

    expect(byId(root, "casos-loja").value).toBe("Loja Nova");
    expect(visibleText(root)).toContain("Loja: Loja Nova.");
    expect(visibleText(root)).not.toContain("Loja Antiga");
  });
});
