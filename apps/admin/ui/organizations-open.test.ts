import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";

/**
 * Lojas opens with the first page of the stores and, on a new search, keeps the table it replaces (dimmer, `aria-busy`)
 * instead of emptying the screen; with nothing to keep it holds the place of the table with five lines.
 */

const page = (names: string[], next: string | null = null) =>
  json({
    next,
    organizations: names.map((name, index) =>
      summary({ id: `org-${index}`, name })
    ),
  });

const withClass = (root: FakeElement, name: string) =>
  allElements(root).find((element) =>
    (element.getAttribute("class") ?? "").split(" ").includes(name)
  );

const resultsOf = (root: FakeElement) => {
  const element = withClass(root, "results");
  if (element === undefined) {
    throw new Error("the results area is not on the screen");
  }
  return element;
};

const skeletonOf = (root: FakeElement) => {
  const element = withClass(root, "skeleton");
  if (element === undefined) {
    throw new Error("the skeleton is not on the screen");
  }
  return element;
};

const table = (root: FakeElement) => byTag(root, "table")[0] as FakeElement;
const storesShown = (root: FakeElement) =>
  byTag(table(root), "tbody")[0]?.children.length ?? 0;

/** An answer the test lets go when it wants to, to look at the screen while the request is out. */
function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

describe("Lojas opens with the first page of the stores", () => {
  it("asks for the first page by itself, with nothing typed, and lists the stores", async () => {
    const { calls, entryCalls, root } = await mount(
      [],
      json(OWNER),
      undefined,
      screenContext(),
      page(["Loja A", "Loja B"])
    );
    expect(entryCalls.map((call) => call.path)).toEqual([
      "/api/organizations?limit=25&query=",
    ]);
    expect(calls.map((call) => call.path)).toEqual(["/api/whoami"]);
    expect(table(root).hasAttribute("hidden")).toBe(false);
    expect(storesShown(root)).toBe(2);
    expect(visibleText(root)).toContain("2 lojas encontradas.");
  });

  it("does not tell the operator to leave the field empty to see all: they are already there", async () => {
    const { root } = await mount(
      [],
      json(OWNER),
      undefined,
      screenContext(),
      page(["Loja A"])
    );
    expect(visibleText(root)).toContain("ID exato da loja ou começo do nome.");
    expect(visibleText(root)).not.toContain("Vazio lista todas");
  });

  it("says when the environment has no store", async () => {
    const { root } = await mount([]);
    expect(visibleText(root)).toContain("Este ambiente ainda não tem loja.");
    expect(table(root).hasAttribute("hidden")).toBe(true);
  });

  it("says what went wrong when the first page cannot be read, and shows no table", async () => {
    const { root } = await mount(
      [],
      json(OWNER),
      undefined,
      screenContext(),
      json({ error: "unavailable" }, 503)
    );
    expect(alertOf(root)?.textContent).toBeTruthy();
    expect(table(root).hasAttribute("hidden")).toBe(true);
  });

  it.each([
    ["Início", "inicio"],
    ["Novo atendimento", "caso-novo"],
    ["Novo pedido de dados", "privacidade-novo"],
  ] as const)(
    "%s, which only picks a store, still waits for the search",
    async (_name, screen) => {
      const { calls } = await mount(
        [],
        json({
          ...OWNER,
          capabilities: [
            "organization:diagnose",
            "platform:read",
            "support_case:manage",
            "privacy_case:manage",
          ],
        }),
        undefined,
        screenContext({ screen })
      );
      expect(
        calls.filter((call) => call.path.startsWith("/api/organizations?"))
      ).toEqual([]);
    }
  );
});

describe("a search typed while the first page is still coming", () => {
  it("shows the result of the search, not the first page that answers after it", async () => {
    const slow = held();
    const { root, search } = await mount(
      [
        json({
          next: null,
          organizations: [summary({ id: "org-7", name: "Loja Sete" })],
        }),
      ],
      json(OWNER),
      undefined,
      screenContext(),
      slow.answer
    );
    await search("org-7");
    expect(storesShown(root)).toBe(1);
    expect(visibleText(root)).toContain("1 loja encontrada.");

    slow.release(page(["Loja A", "Loja B", "Loja C"], "cursor-1"));
    await flush();

    expect(storesShown(root)).toBe(1);
    expect(visibleText(root)).toContain("1 loja encontrada.");
    expect(visibleText(root)).not.toContain("Há mais");
    expect(buttons(root, "Carregar mais")[0]?.hasAttribute("hidden")).toBe(
      true
    );
  });

  it("keeps the search when the first page fails after it", async () => {
    const slow = held();
    const { root, search } = await mount(
      [page(["Loja Sete"])],
      json(OWNER),
      undefined,
      screenContext(),
      slow.answer
    );
    await search("Loja Sete");
    slow.release(json({ error: "unavailable" }, 503));
    await flush();

    expect(storesShown(root)).toBe(1);
    expect(alertOf(root)).toBeUndefined();
    expect(resultsOf(root).hasAttribute("aria-busy")).toBe(false);
  });
});

describe("a new search keeps the table until the answer comes (CFG-52)", () => {
  it("dims the table of before and marks the area busy, with the skeleton out of the way", async () => {
    const wait = held();
    const { root, search } = await mount(
      [wait.answer],
      json(OWNER),
      undefined,
      screenContext(),
      page(["Loja A", "Loja B"])
    );
    const searching = search("Loja");
    await flush();

    const area = resultsOf(root);
    expect(area.getAttribute("aria-busy")).toBe("true");
    expect(area.getAttribute("class")).toBe("results refreshing");
    expect(table(root).hasAttribute("hidden")).toBe(false);
    expect(storesShown(root)).toBe(2);
    expect(skeletonOf(root).hasAttribute("hidden")).toBe(true);

    wait.release(page(["Loja C"]));
    await searching;
    await flush();

    expect(area.hasAttribute("aria-busy")).toBe(false);
    expect(area.getAttribute("class")).toBe("results");
    expect(storesShown(root)).toBe(1);
    expect(visibleText(root)).toContain("1 loja encontrada.");
  });

  it("holds the place of the table with five lines while there is nothing to keep, and takes them away with the answer", async () => {
    const wait = held();
    const { root } = await mount(
      [],
      json(OWNER),
      undefined,
      screenContext(),
      wait.answer
    );
    await flush();

    const skeleton = skeletonOf(root);
    expect(skeleton.hasAttribute("hidden")).toBe(false);
    expect(skeleton.getAttribute("aria-hidden")).toBe("true");
    expect(skeleton.children).toHaveLength(5);
    expect(table(root).hasAttribute("hidden")).toBe(true);
    expect(resultsOf(root).getAttribute("aria-busy")).toBe("true");
    expect(resultsOf(root).getAttribute("class")).toBe("results");

    wait.release(page(["Loja A"]));
    await flush();

    expect(skeleton.hasAttribute("hidden")).toBe(true);
    expect(resultsOf(root).hasAttribute("aria-busy")).toBe(false);
    expect(storesShown(root)).toBe(1);
  });

  it("still says in words that it is searching, for the screen reader", async () => {
    const wait = held();
    const { root, search } = await mount(
      [wait.answer],
      json(OWNER),
      undefined,
      screenContext(),
      page(["Loja A"])
    );
    const searching = search("Loja");
    await flush();
    expect(visibleText(root)).toContain("Buscando lojas…");
    wait.release(page(["Loja A"]));
    await searching;
  });

  it("leaves no store of the search before when the new one fails", async () => {
    const { root, search } = await mount(
      [json({ error: "unavailable" }, 503)],
      json(OWNER),
      undefined,
      screenContext(),
      page(["Loja A", "Loja B"], "cursor-1")
    );
    await search("Loja");

    expect(alertOf(root)?.textContent).toBeTruthy();
    expect(storesShown(root)).toBe(0);
    expect(table(root).hasAttribute("hidden")).toBe(true);
    expect(buttons(root, "Carregar mais")[0]?.hasAttribute("hidden")).toBe(
      true
    );
    expect(resultsOf(root).hasAttribute("aria-busy")).toBe(false);
  });

  it("does not dim the table when it only adds the next page", async () => {
    const wait = held();
    const { root } = await mount(
      [wait.answer],
      json(OWNER),
      undefined,
      screenContext(),
      page(["Loja A"], "cursor-1")
    );
    buttons(root, "Carregar mais")[0]?.click();
    await flush();

    expect(resultsOf(root).getAttribute("aria-busy")).toBe("true");
    expect(resultsOf(root).getAttribute("class")).toBe("results");
    expect(storesShown(root)).toBe(1);

    wait.release(
      json({
        next: null,
        organizations: [summary({ id: "org-9", name: "Loja Z" })],
      })
    );
    await flush();
    expect(storesShown(root)).toBe(2);
    expect(resultsOf(root).hasAttribute("aria-busy")).toBe(false);
  });
});
