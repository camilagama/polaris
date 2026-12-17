import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { allElements, buttons, byTag, type FakeElement } from "./test-dom";
import { alertOf, flush, json, mount, OWNER, screenContext } from "./test-page";

const WHOAMI = "/api/whoami";
const LABEL = "Recarregar o atendimento";
const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const OFFLINE = () => new TypeError("offline");
const DOWN = () => json({ error: "unavailable" }, 503);
const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

const retryOf = (root: FakeElement) =>
  buttons(root, "Tentar de novo").find(
    (button) => !button.hasAttribute("hidden")
  );

const PAGE_TAGS = ["h1", "h2", "section"];

/** What a screen is made of: how many titles and sections are in the page, and how many were ever built. */
function shapeOf(page: Awaited<ReturnType<typeof mount>>) {
  return PAGE_TAGS.map((tag) => ({
    built: page.document.created.filter((created) => created === tag).length,
    inPage: byTag(page.root, tag).length,
    tag,
  }));
}

describe("Tentar de novo: a tela é montada uma vez só", () => {
  it.each([
    ["Minha conta e permissões", "configuracoes"],
    ["Buscar loja", "lojas"],
  ])(
    "%s has the titles, the sections and the reads of an opening without failure",
    async (_name, screen) => {
      const context = screenContext({ screen });
      const clean = await mount([], json(OWNER), undefined, context);
      const retried = await mount([], OFFLINE(), undefined, context);
      expect(shapeOf(retried).map(({ built }) => built)).toEqual([0, 0, 0]);
      retried.queue.push(json(OWNER));
      retryOf(retried.root)?.click();
      await flush();
      expect(retryOf(retried.root)).toBeUndefined();
      expect(alertOf(retried.root)).toBeUndefined();
      const expected = shapeOf(clean);
      expect(expected.find(({ tag }) => tag === "h2")?.inPage).toBeGreaterThan(
        0
      );
      expect(expected.find(({ tag }) => tag === "section")?.inPage).toBe(
        expected.find(({ tag }) => tag === "section")?.built
      );
      expect(shapeOf(retried)).toEqual(expected);
      expect(retried.calls.map((call) => call.path)).toEqual([WHOAMI, WHOAMI]);
      expect(retried.entryCalls).toHaveLength(clean.entryCalls.length);
      expect(allElements(retried.root)).toHaveLength(
        allElements(clean.root).length
      );
    }
  );
});

const CASE_SCREENS = [
  { name: "Atendimento", screen: "caso", who: OWNER },
  { name: "Pedido de dados", screen: "privacidade-caso", who: PRIVACY },
] as const;

const visibleReloads = (root: FakeElement) =>
  buttons(root, LABEL).filter((button) => !button.hasAttribute("hidden"));

describe.each(CASE_SCREENS)(
  "$name: Recarregar o atendimento depois do pagehide",
  ({ screen, who }) => {
    const open = (answers: Parameters<typeof mount>[0]) =>
      mount(answers, json(who), undefined, screenContext({ id: CASE, screen }));

    it("does not show when the first read, in course at the pagehide, fails afterwards", async () => {
      const first = held();
      const { calls, document, root } = await open([first.answer]);
      expect(calls.map((call) => call.path)).toHaveLength(2);
      expect(buttons(root, LABEL)).toHaveLength(0);
      document.defaultView.dispatch("pagehide");
      first.release(DOWN());
      await flush();
      expect(alertOf(root)?.textContent).not.toBe(PROBLEM_TEXT.network);
      expect(buttons(root, LABEL)).toHaveLength(0);
    });

    it("does not bring the button back when the button was on the screen before the pagehide", async () => {
      const reread = held();
      const { calls, document, root } = await open([DOWN(), reread.answer]);
      expect(visibleReloads(root)).toHaveLength(1);
      visibleReloads(root)[0]?.click();
      await flush();
      expect(calls).toHaveLength(3);
      document.defaultView.dispatch("pagehide");
      expect(buttons(root, LABEL)).toHaveLength(0);
      reread.release(DOWN());
      await flush();
      expect(buttons(root, LABEL)).toHaveLength(0);
    });
  }
);
