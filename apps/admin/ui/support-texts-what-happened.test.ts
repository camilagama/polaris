import { describe, expect, it } from "vitest";
import { createApi, PROBLEM_TEXT } from "./api";
import { createDom } from "./dom";
import {
  allElements,
  buttons,
  byId,
  byTag,
  FakeDocument,
  type FakeElement,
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
import type { SupportCaseSummary } from "./types";
import { supportCasesView } from "./views/support-case";

/**
 * Two sentences of the support screens that may only say what happened: a 400 on the list of cases does not send the
 * operator back to a store they never chose, and the count of a store's cases is of the rows on screen, since the
 * data requests leave the page after it was cut at the server.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NO_DIAGNOSE = {
  ...OWNER,
  capabilities: ["platform:read", "support_case:manage"],
};
const BY_NAME =
  "O filtro não foi aceito. Escolha a loja de novo pelo nome." as const;
const BY_ID =
  "O filtro não foi aceito: use o ID da loja, até 128 caracteres." as const;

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

const filterBy = async (root: FakeElement, typed: string) => {
  byId(root, "casos-loja").value = typed;
  buttons(root, "Filtrar")[0]?.click();
  await flush();
};

describe("a 400 on the list of cases", () => {
  it.each([
    ["name", undefined],
    ["ID", json(NO_DIAGNOSE)],
  ])(
    "is the Admin's error with no store in the filter, searched by %s",
    async (_by, who) => {
      const { root } = await list([json({}, 400)], {}, who);

      expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    }
  );

  it.each([
    ["name", undefined],
    ["ID", json(NO_DIAGNOSE)],
  ])(
    "is the Admin's error once the store of the address was taken off, by %s",
    async (_by, who) => {
      // with a case on the first page the screen takes the store's name from it and asks nothing else
      const { calls, root } = await list(
        [json({ cases: [caseOf(0)], next: null }), json({}, 400)],
        { store: STORE },
        who
      );

      await filterBy(root, "");

      expect(calls.at(-1)?.path).not.toContain("organizationId");

      expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    }
  );

  it("still refuses the filter of an ID the operator typed", async () => {
    const { root } = await list(
      [json({ cases: [], next: null }), json({}, 400)],
      {},
      json(NO_DIAGNOSE)
    );

    await filterBy(root, STORE);

    expect(alertOf(root)?.textContent).toBe(BY_ID);
  });

  it("still asks for the store again once one was chosen by its name", async () => {
    const { root } = await list([
      json({ cases: [], next: null }),
      json({
        next: null,
        organizations: [{ id: STORE, name: "Loja da Ana" }],
      }),
      json({}, 400),
    ]);

    await filterBy(root, "Loja da Ana");

    expect(alertOf(root)?.textContent).toBe(BY_NAME);
  });
});

function caseOf(
  index: number,
  kind: SupportCaseSummary["kind"] = "support"
): SupportCaseSummary {
  return {
    closedAt: null,
    id: `0199a0a0-0000-7000-8000-${String(index).padStart(12, "0")}`,
    kind,
    openedAt: "2026-10-28T13:05:00.000Z",
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu ajuda",
    status: "open",
  };
}

/** A full page of the server: the support cases first, the rest are data requests, which the list leaves out. */
const pageWith = (support: number) =>
  Array.from({ length: 50 }, (_, index) =>
    caseOf(index, index < support ? "support" : "privacy_access")
  );

async function listed(cases: SupportCaseSummary[], next: string | null) {
  const dom = createDom(new FakeDocument() as unknown as Document);
  const api = createApi(() => Promise.resolve(json({ cases, next })));
  const view = supportCasesView(dom, api, {
    canRead: true,
    onRead: () => undefined,
    readHint: null,
  });
  const root = view.element as unknown as FakeElement;
  view.show(STORE);
  buttons(root, "Ver atendimentos abertos desta loja")[0]?.click();
  await flush();
  return {
    rows: byTag(root, "tbody")[0]?.children.length,
    said: allElements(root).find(
      (element) => element.getAttribute("role") === "status"
    )?.textContent,
    table: byTag(root, "table")[0],
  };
}

describe("the count of a store's cases when the server has more", () => {
  it.each([
    [2, "2 atendimentos abertos. Mostrando os 2 mais recentes."],
    [49, "49 atendimentos abertos. Mostrando os 49 mais recentes."],
    [1, "1 atendimento aberto. Mostrando o mais recente."],
  ])("says the number of rows on screen: %i", async (support, sentence) => {
    const { rows, said } = await listed(pageWith(support), "cursor-1");

    expect(rows).toBe(support);
    expect(said).toBe(sentence);
  });

  it("does not say the store has no case open when the whole page was of data requests", async () => {
    const { said, table } = await listed(pageWith(0), "cursor-1");

    expect(said).toBe(
      "Nenhum atendimento de suporte entre os 50 casos abertos mais recentes desta loja."
    );
    expect(table?.hasAttribute("hidden")).toBe(true);
  });
});

describe("the count of a store's cases when the server has no more", () => {
  it.each([
    [
      0,
      "Nenhum atendimento aberto desta loja. Abra um atendimento para ler a cobrança.",
    ],
    [1, "1 atendimento aberto."],
    [2, "2 atendimentos abertos."],
  ])("counts %i rows and promises no other", async (support, sentence) => {
    const { said } = await listed(pageWith(support), null);

    expect(said).toBe(sentence);
  });
});
