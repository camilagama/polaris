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
 * Opening a case whose answer never arrived: the sentence tells the operator to look at the open cases first, and the
 * link to them sits right after it, so a second tap on the button is not the easiest way out. A refusal says what was
 * wrong and shows no link.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const UNKNOWN_TEXT =
  "Não foi possível confirmar se o atendimento foi aberto. Veja os atendimentos abertos desta loja antes de tentar de novo.";
const LINK_TEXT = "Ver os atendimentos abertos";
const REASON = "Dono pediu ajuda";

const opened = {
  id: CASE,
  kind: "support",
  openedAt: "2026-10-28T13:05:00.000Z",
  organizationId: STORE,
  reason: REASON,
  status: "open",
};

const namePage = json({
  next: null,
  organizations: [summary({ id: STORE, name: "Loja da Ana" })],
});

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

async function ready(answers: Answer[]) {
  return await mount(
    [namePage, ...answers],
    undefined,
    undefined,
    screenContext({ screen: "caso-novo", store: STORE })
  );
}

const isShown = (element: FakeElement): boolean =>
  !element.hasAttribute("hidden") &&
  (element.parent === null || isShown(element.parent));

const shownLinks = (root: FakeElement) =>
  allElements(root).filter(
    (element) => element.tagName.toLowerCase() === "a" && isShown(element)
  );

const casesLink = (root: FakeElement) =>
  shownLinks(root).filter(
    (link) =>
      link.getAttribute("href") === "/casos" && link.textContent === LINK_TEXT
  );

const type = (root: FakeElement, text: string) => {
  byId(root, "motivo").value = text;
  byId(root, "motivo").dispatch("input");
};

const submit = async (root: FakeElement) => {
  buttons(root, "Abrir atendimento")[0]?.click();
  await flush();
};

describe("opening a case without a confirmation", () => {
  const unconfirmed: [string, Answer][] = [
    ["a network error", new Error("offline")],
    ["a 500", json({}, 500)],
    ["a 503", json({}, 503)],
    [
      "a 201 with an ID that is not a UUID",
      json({ ...opened, id: "../x" }, 201),
    ],
  ];

  it.each(unconfirmed)(
    "shows the sentence and the link to the open cases on %s",
    async (_name, answer) => {
      const { navigations, root } = await ready([answer]);

      type(root, REASON);
      await submit(root);

      expect(alertOf(root)?.textContent).toBe(UNKNOWN_TEXT);
      expect(casesLink(root)).toHaveLength(1);
      expect(navigations).toEqual([]);
    }
  );

  it("keeps the button for another try and the reason that was typed", async () => {
    const { root } = await ready([new Error("offline")]);

    type(root, REASON);
    await submit(root);

    expect(byId(root, "motivo").value).toBe(REASON);
    expect(
      buttons(root, "Abrir atendimento")[0]?.getAttribute("aria-disabled")
    ).toBe("false");
  });

  it("keeps the focus on the sentence and puts the link right after it in the keyboard order", async () => {
    const { document, root } = await ready([new Error("offline")]);

    type(root, REASON);
    await submit(root);

    const alert = alertOf(root);
    const [link] = casesLink(root);
    expect(document.activeElement).toBe(alert);
    const order = allElements(root);
    const stops = order.filter(
      (element) =>
        element === alert ||
        (element.tagName.toLowerCase() === "a" && isShown(element)) ||
        (element.tagName.toLowerCase() === "button" && isShown(element))
    );
    expect(stops.indexOf(link as FakeElement)).toBe(
      stops.indexOf(alert as FakeElement) + 1
    );
  });

  it("takes the link away when the new try starts, and goes to the case on a 201", async () => {
    const wait = pending();
    const { navigations, root } = await ready([
      new Error("offline"),
      wait.answer,
    ]);

    type(root, REASON);
    await submit(root);
    expect(casesLink(root)).toHaveLength(1);

    await submit(root);
    expect(casesLink(root)).toHaveLength(0);
    expect(visibleText(root)).not.toContain(UNKNOWN_TEXT);

    wait.release(json(opened, 201));
    await flush();

    expect(casesLink(root)).toHaveLength(0);
    expect(navigations).toEqual([`/casos/${CASE}`]);
  });

  it("brings the link back when the new try also ends without a confirmation", async () => {
    const wait = pending();
    const { root } = await ready([new Error("offline"), wait.answer]);

    type(root, REASON);
    await submit(root);
    await submit(root);
    expect(casesLink(root)).toHaveLength(0);

    wait.release(json({}, 503));
    await flush();

    expect(alertOf(root)?.textContent).toBe(UNKNOWN_TEXT);
    expect(casesLink(root)).toHaveLength(1);
  });

  it("does not leave the link behind when the next try is refused", async () => {
    const { root } = await ready([
      new Error("offline"),
      json({ error: "invalid_reason" }, 400),
    ]);

    type(root, REASON);
    await submit(root);
    expect(casesLink(root)).toHaveLength(1);

    await submit(root);

    expect(byId(root, "motivo-erro").textContent).toContain(
      "O motivo não foi aceito"
    );
    expect(casesLink(root)).toHaveLength(0);
  });
});

describe("opening a case that the server refused", () => {
  it("shows no link when the reason is refused (400)", async () => {
    const { root } = await ready([json({ error: "invalid_reason" }, 400)]);

    type(root, REASON);
    await submit(root);

    expect(byId(root, "motivo-erro").textContent).toContain(
      "O motivo não foi aceito"
    );
    expect(casesLink(root)).toHaveLength(0);
  });

  it("shows no link when the store is not found (404)", async () => {
    const { root } = await ready([json({}, 404)]);

    type(root, REASON);
    await submit(root);

    expect(alertOf(root)?.textContent).toBe("Esta loja não foi encontrada.");
    expect(casesLink(root)).toHaveLength(0);
  });
});
