import { describe, expect, it } from "vitest";
import { createApi } from "./api";
import { createDom } from "./dom";
import {
  buttons,
  byTag,
  FakeDocument,
  type FakeElement,
  visibleText,
} from "./test-dom";
import { diagnostics, flush, json, mount, screenContext } from "./test-page";
import type { SupportCaseSummary } from "./types";
import { supportCasesView } from "./views/support-case";

/**
 * The two lists of a store's open support cases ask the server for that kind only: the server cuts the page at its size,
 * so data requests asked for together with them can push every support case out of it.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const PRIVACY_REASON = "Titular pediu os dados";
const SUPPORT_REASON = "Dono pediu ajuda";

function caseOf(
  index: number,
  overrides: Partial<SupportCaseSummary> = {}
): SupportCaseSummary {
  return {
    closedAt: null,
    id: `0199a0a0-0000-7000-8000-${String(index).padStart(12, "0")}`,
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: SUPPORT_REASON,
    status: "open",
    ...overrides,
  };
}

const privacyCase = (index: number) =>
  caseOf(index, { kind: "privacy", reason: PRIVACY_REASON });

/** Newest first, as the server orders them: 50 data requests opened after the only support case. */
const STORED = [
  ...Array.from({ length: 50 }, (_, index) => privacyCase(index + 1)),
  caseOf(99),
];

/** The list route as the server answers it: the kind asked for is applied before the page is cut. */
function casesPage(path: string): Response {
  const query = new URL(path, "https://admin.example.invalid").searchParams;
  const kind = query.get("kind");
  const limit = Number(query.get("limit"));
  const found = STORED.filter((item) => kind === null || item.kind === kind);
  return json({
    cases: found.slice(0, limit),
    next: found.length > limit ? "cursor-1" : null,
  });
}

/** The card reads the list as the screen opens: the answer waits until the path asked for is known. */
async function storeCard(answer: (path: string) => Response) {
  let release: (response: Response) => void = () => undefined;
  const list = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const page = await mount(
    [() => list, json(diagnostics({ id: STORE }))],
    undefined,
    undefined,
    screenContext({ id: STORE, screen: "loja" })
  );
  const paths = page.calls
    .map((call) => call.path)
    .filter((path) => path.startsWith("/api/support-cases?"));
  release(answer(paths[0] ?? ""));
  await flush();
  return { paths, root: page.root };
}

async function billingList(answer: (path: string) => Response) {
  const dom = createDom(new FakeDocument() as unknown as Document);
  const paths: string[] = [];
  const api = createApi((path) => {
    paths.push(path);
    return Promise.resolve(answer(path));
  });
  const view = supportCasesView(dom, api, {
    canRead: true,
    onRead: () => undefined,
    readHint: null,
  });
  const root = view.element as unknown as FakeElement;
  view.show(STORE);
  buttons(root, "Ver atendimentos abertos desta loja")[0]?.click();
  await flush();
  return { paths, root };
}

const LISTS = [
  {
    name: "the store's card",
    open: storeCard,
    rows: (root: FakeElement) =>
      byTag(root, "li").filter((line) =>
        line.textContent.startsWith("Aberto em ")
      ),
  },
  {
    name: "the billing list",
    open: billingList,
    rows: (root: FakeElement) =>
      byTag(byTag(root, "tbody")[0] as FakeElement, "tr"),
  },
];

describe.each(LISTS)("$name asks for support cases only", (list) => {
  it("finds the support case behind 50 newer data requests and counts it", async () => {
    const { paths, root } = await list.open(casesPage);

    expect(paths).toHaveLength(1);
    expect(
      new URL(
        paths[0] ?? "",
        "https://admin.example.invalid"
      ).searchParams.getAll("kind")
    ).toEqual(["support"]);
    const rows = list.rows(root);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain(SUPPORT_REASON);
    expect(visibleText(root)).toContain("1 atendimento aberto.");
    expect(visibleText(root)).not.toContain("Só há pedidos de dados");
  });

  it("does not show a data request that comes all the same", async () => {
    const { root } = await list.open(() =>
      json({ cases: [privacyCase(1), caseOf(99)], next: null })
    );

    expect(list.rows(root)).toHaveLength(1);
    expect(visibleText(root)).not.toContain(PRIVACY_REASON);
    expect(visibleText(root)).toContain("1 atendimento aberto.");
  });
});
