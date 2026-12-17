import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  screenContext,
  summary,
} from "./test-page";

/**
 * The store's name is read when the screen opens and can answer late. Once the operator has sent the opening, the
 * notice and the link belong to that answer: a failed or empty name read must not replace them or take the focus.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const UNKNOWN_TEXT =
  "Não foi possível confirmar se o atendimento foi aberto. Veja os atendimentos abertos desta loja antes de tentar de novo.";
const SENDING_TEXT = "Abrindo o atendimento…";
const LINK_TEXT = "Ver os atendimentos abertos";
const NOT_FOUND_TEXT = "Esta loja não foi encontrada.";
const REASON = "Dono pediu ajuda";

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

const nameFailures: [string, () => Response, string][] = [
  [
    "fails",
    () => json({}, 500),
    "Erro no Admin. Tente de novo; se continuar, avise a engenharia.",
  ],
  [
    "finds no store",
    () => json({ next: null, organizations: [] }),
    NOT_FOUND_TEXT,
  ],
];

async function mounted(answers: Answer[]) {
  return await mount(
    answers,
    undefined,
    undefined,
    screenContext({ screen: "caso-novo", store: STORE })
  );
}

const isShown = (element: FakeElement): boolean =>
  !element.hasAttribute("hidden") &&
  (element.parent === null || isShown(element.parent));

const casesLinks = (root: FakeElement) =>
  allElements(root).filter(
    (element) =>
      element.tagName.toLowerCase() === "a" &&
      isShown(element) &&
      element.getAttribute("href") === "/casos" &&
      element.textContent === LINK_TEXT
  );

const submit = async (root: FakeElement) => {
  byId(root, "motivo").value = REASON;
  byId(root, "motivo").dispatch("input");
  buttons(root, "Abrir atendimento")[0]?.click();
  await flush();
};

describe("a store name that fails to read after the opening was sent", () => {
  it.each(nameFailures)(
    "keeps the sentence, the link and the focus when the opening had no confirmation and the name read %s",
    async (_name, failure) => {
      const name = pending();
      const { document, root } = await mounted([
        name.answer,
        new Error("offline"),
      ]);

      await submit(root);
      const alert = alertOf(root);
      expect(alert?.textContent).toBe(UNKNOWN_TEXT);
      expect(document.activeElement).toBe(alert);

      name.release(failure());
      await flush();

      expect(alertOf(root)?.textContent).toBe(UNKNOWN_TEXT);
      expect(casesLinks(root)).toHaveLength(1);
      expect(document.activeElement).toBe(alert);
    }
  );

  it.each(nameFailures)(
    "keeps Abrindo o atendimento… while the opening is on its way and the name read %s",
    async (_name, failure) => {
      const name = pending();
      const sending = pending();
      const { navigations, root } = await mounted([
        name.answer,
        sending.answer,
      ]);

      await submit(root);
      expect(visibleText(root)).toContain(SENDING_TEXT);

      name.release(failure());
      await flush();

      expect(visibleText(root)).toContain(SENDING_TEXT);
      expect(visibleText(root)).not.toContain(NOT_FOUND_TEXT);
      expect(alertOf(root)).toBeUndefined();

      sending.release(
        json(
          {
            id: CASE,
            kind: "support",
            openedAt: "2026-10-28T13:05:00.000Z",
            organizationId: STORE,
            reason: REASON,
            status: "open",
          },
          201
        )
      );
      await flush();
      expect(navigations).toEqual([`/casos/${CASE}`]);
    }
  );
});

describe("a store name that fails to read before the opening is sent", () => {
  it.each(nameFailures)(
    "shows the failure as before when the read %s",
    async (_name, failure, text) => {
      const { root } = await mounted([failure()]);

      expect(alertOf(root)?.textContent).toBe(text);
    }
  );

  it("still writes the name on the store line when the read succeeds after the opening was sent", async () => {
    const name = pending();
    const { root } = await mounted([name.answer, new Error("offline")]);

    await submit(root);
    name.release(
      json({
        next: null,
        organizations: [summary({ id: STORE, name: "Loja da Ana" })],
      })
    );
    await flush();

    expect(byId(root, "caso-loja").textContent).toContain("Loja da Ana");
    expect(alertOf(root)?.textContent).toBe(UNKNOWN_TEXT);
  });
});
