import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import { json, mount, OWNER, screenContext } from "./test-page";

/**
 * Loja says where the store's actions are in one short sentence, with the button that opens the case beside it, and the
 * sentence names only what this operator can do (CFG-55).
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const none = () => json({ cases: [], next: null });
const readFailure = () => json({ error: "unavailable" }, 503);

const open = (...capabilities: string[]) =>
  mount(
    [none(), readFailure()],
    json({
      ...OWNER,
      capabilities: [
        "organization:diagnose",
        "support_case:manage",
        ...capabilities,
      ],
    }),
    undefined,
    screenContext({ id: STORE, screen: "loja" })
  );

const row = (root: FakeElement) =>
  allElements(root).find(
    (element) => element.getAttribute("class") === "hint-row"
  );

describe("the sentence that says where to suspend, and its button", () => {
  it.each([
    [
      "suspend and classify",
      ["organization:suspend", "organization:classify"],
      "Para suspender, reativar ou marcar a loja como interna, abra um atendimento.",
    ],
    [
      "suspend only",
      ["organization:suspend"],
      "Para suspender ou reativar, abra um atendimento.",
    ],
    [
      "classify only",
      ["organization:classify"],
      "Para marcar a loja como interna, abra um atendimento.",
    ],
  ])(
    "says one short sentence for an operator who can %s, and the button is in the same row",
    async (_name, capabilities, sentence) => {
      const { root } = await open(...capabilities);
      const line = row(root);
      expect(line).toBeDefined();
      expect(line?.children[0]?.textContent).toBe(sentence);
      expect(
        byTag(line as FakeElement, "a").map((link) => link.getAttribute("href"))
      ).toEqual([`/casos/novo?loja=${STORE}`]);
      expect(visibleText(root)).not.toContain(
        "Sem atendimento aberto, abra um para agir."
      );
    }
  );

  it("gives an operator who can neither the button alone, with no sentence about acting", async () => {
    const { root } = await open();
    expect(row(root)).toBeUndefined();
    expect(visibleText(root)).not.toContain("abra um atendimento.");
    expect(byTag(root, "a").map((link) => link.getAttribute("href"))).toContain(
      `/casos/novo?loja=${STORE}`
    );
    expect(buttons(root, "Suspender a loja")).toHaveLength(0);
  });
});
