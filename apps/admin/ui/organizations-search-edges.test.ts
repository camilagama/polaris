import { describe, expect, it } from "vitest";
import { MAX_QUERY_LENGTH } from "./search-limits";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";

/**
 * Lojas at its edges: what the field asks of the browser, the hint of a search that found nothing, where the focus
 * is after a search, the longest text the server takes and a second touch on "Carregar mais".
 */

const EMPTY_HINT = "Tente menos letras do nome";

const page = (names: string[], next: string | null = null) =>
  json({
    next,
    organizations: names.map((name, index) =>
      summary({ id: `org-${name}-${index}`, name })
    ),
  });

/** An answer the test lets go when it wants to, to look at the screen while the request is out. */
function held() {
  let release: (answer: Response) => void = () => undefined;
  const promise = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const answer: Answer = () => promise;
  return { answer, release: (response: Response) => release(response) };
}

const lojas = (answers: Answer[], entry: Answer = page([])) =>
  mount(answers, json(OWNER), undefined, screenContext(), entry);

const focusedText = (root: FakeElement) =>
  root.ownerDocument.activeElement?.textContent;

const shownHints = (root: FakeElement) =>
  allElements(root).filter(
    (element) =>
      element.getAttribute("class") === "hint" &&
      !element.hasAttribute("hidden") &&
      element.textContent.startsWith(EMPTY_HINT)
  );

describe("Lojas at its edges", () => {
  it("asks the browser not to suggest store names typed before", async () => {
    const { root } = await lojas([]);

    expect(byId(root, "busca").getAttribute("autocomplete")).toBe("off");
  });

  it("takes away the hint of the search that found nothing while the next one is on its way", async () => {
    const next = held();
    const { root, search } = await lojas([page([]), next.answer]);
    await search("xyz");
    expect(shownHints(root)).toHaveLength(1);

    await search("abc");

    expect(shownHints(root)).toHaveLength(0);
    next.release(json({ next: null, organizations: [summary()] }));
    await flush();
    expect(visibleText(root)).toContain("1 loja encontrada.");
  });

  it("leaves the focus where it was when a search, or the read on opening, brings stores", async () => {
    const { root, search } = await lojas([page(["Loja B"])], page(["Loja A"]));
    expect(focusedText(root)).not.toBe("Ver loja");

    await search("loja");

    expect(visibleText(root)).toContain("Loja B");
    expect(focusedText(root)).not.toBe("Ver loja");
  });

  it("sends a text of exactly the longest length the server takes", async () => {
    const longest = "a".repeat(MAX_QUERY_LENGTH);
    const { calls, search } = await lojas([page([])]);

    await search(longest);

    expect(calls.at(-1)?.path).toBe(
      `/api/organizations?limit=25&query=${longest}`
    );
  });

  it("reads the next page once when Carregar mais is touched again before it answers", async () => {
    const next = held();
    const { calls, root } = await lojas(
      [next.answer],
      page(["Loja A"], "org-1")
    );
    const more = () => buttons(root, "Carregar mais")[0]?.click();

    more();
    more();
    await flush();

    expect(calls.filter((call) => call.path.includes("after="))).toHaveLength(
      1
    );
  });
});
