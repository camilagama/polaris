import { describe, expect, it } from "vitest";
import { createApi, PROBLEM_TEXT } from "./api";
import { createDom } from "./dom";
import {
  buttons,
  byTag,
  FakeDocument,
  type FakeElement,
  visibleText,
} from "./test-dom";
import { alertOf, flush, json } from "./test-page";
import type { SupportCaseSummary } from "./types";
import { supportCasesView } from "./views/support-case";

/**
 * The open cases of the store chosen, as the billing block holds them: what a row shows, one request per touch, and
 * that nothing of one store is left, or painted late, once another is shown.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const OTHER_STORE = "0199a0a0-0000-7000-8000-0000000000a2";
const LIST = "Ver atendimentos abertos desta loja";
const HINT = "A leitura fica registrada.";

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

function pending() {
  let release: (response: Response) => void = () => undefined;
  const promise = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function shown(answers: (Response | Promise<Response>)[]) {
  const dom = createDom(new FakeDocument() as unknown as Document);
  const paths: string[] = [];
  const api = createApi((path) => {
    paths.push(path);
    return Promise.resolve(answers.shift() as Response);
  });
  const view = supportCasesView(dom, api, {
    canRead: true,
    onRead: () => undefined,
    readHint: dom.el("p", { hidden: "", id: "dica" }, HINT),
  });
  const root = view.element as unknown as FakeElement;
  view.show(STORE);
  return { paths, root, view };
}

const listCases = async (root: FakeElement) => {
  const [button] = buttons(root, LIST);
  if (button === undefined) {
    throw new Error("no button to list the cases");
  }
  button.click();
  await flush();
};

const table = (root: FakeElement) => byTag(root, "table")[0];

describe("a case of the list", () => {
  it("shows the start of a long reason and keeps the whole of it in the tooltip", async () => {
    const reason = "a".repeat(500);
    const { root } = shown([casesPage([caseOf({ reason })])]);

    await listCases(root);

    const span = byTag(root, "span").find(
      (item) => item.getAttribute("class") === "reason"
    );
    expect(span?.textContent).toBe(`${"a".repeat(120)}…`);
    expect(span?.getAttribute("title")).toBe(reason);
  });

  it("says that only the most recent are shown when there are more", async () => {
    const full = Array.from({ length: 50 }, () => caseOf());
    const { root } = shown([casesPage(full, "cursor-1")]);

    await listCases(root);

    expect(visibleText(root)).toContain(
      "50 atendimentos abertos. Mostrando os 50 mais recentes."
    );
  });

  it("says the Admin failed on a 400, which is nothing the operator typed", async () => {
    const { root } = shown([json({}, 400)]);

    await listCases(root);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
  });

  it("asks once when the button is touched twice", async () => {
    const slow = pending();
    const { paths, root } = shown([slow.promise, casesPage()]);

    await listCases(root);
    await listCases(root);

    expect(paths).toHaveLength(1);
  });
});

describe("another store shown", () => {
  it("leaves no row, header, hint or count of the store before", async () => {
    const { root, view } = shown([casesPage([caseOf()])]);
    await listCases(root);
    expect(visibleText(root)).toContain(HINT);

    view.show(OTHER_STORE);

    expect(table(root)?.hasAttribute("hidden")).toBe(true);
    expect(byTag(root, "tbody")[0]?.children).toHaveLength(0);
    expect(visibleText(root)).not.toContain(HINT);
    expect(visibleText(root)).not.toContain("1 atendimento aberto.");
  });

  it("is not told it has no case by the late answer about the store before", async () => {
    const late = pending();
    const { paths, root, view } = shown([late.promise]);
    await listCases(root);
    expect(paths).toHaveLength(1);

    view.show(OTHER_STORE);
    late.release(casesPage([caseOf()]));
    await flush();

    expect(visibleText(root)).not.toContain("Nenhum atendimento aberto");
  });

  it("lists its own cases while the read about the store before is still out", async () => {
    const late = pending();
    const { paths, root, view } = shown([late.promise, casesPage()]);
    await listCases(root);

    view.show(OTHER_STORE);
    expect(buttons(root, LIST)[0]?.getAttribute("aria-disabled")).toBe("false");
    await listCases(root);

    expect(paths).toHaveLength(2);
    expect(paths[1]).toContain(`organizationId=${OTHER_STORE}`);
  });
});
