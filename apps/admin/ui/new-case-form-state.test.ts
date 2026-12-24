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
  OWNER,
  screenContext,
  summary,
} from "./test-page";

/** Abrir atendimento: what stays on the form from one try to the next, and what the screen asks without permission. */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const OPEN = "Abrir atendimento";
const REASON = "Dono pediu ajuda";
const LINK = "Ver os atendimentos abertos";

const storePage = () =>
  json({
    next: null,
    organizations: [summary({ id: STORE, name: "Loja da Ana" })],
  });

const fromStore = (answers: Answer[], name: Answer = storePage()) =>
  mount(
    [name, ...answers],
    undefined,
    undefined,
    screenContext({ screen: "caso-novo", store: STORE })
  );

const type = (root: FakeElement, text: string) => {
  byId(root, "motivo").value = text;
  byId(root, "motivo").dispatch("input");
};

const submit = async (root: FakeElement) => {
  const [button] = buttons(root, OPEN);
  if (button === undefined) {
    throw new Error("no open button");
  }
  button.click();
  await flush();
};

const fieldError = (root: FakeElement) => ({
  invalid: byId(root, "motivo").getAttribute("aria-invalid"),
  text: byId(root, "motivo-erro").textContent,
});

const NO_ERROR = { invalid: null, text: "" };

const pending: Answer = () => new Promise<Response>(() => undefined);

describe("the refusal of a reason", () => {
  it("goes away as soon as the reason is changed", async () => {
    const { root } = await fromStore([]);
    await submit(root);
    expect(fieldError(root).invalid).toBe("true");

    type(root, REASON);

    expect(fieldError(root)).toEqual(NO_ERROR);
  });

  it("goes away when the next try is sent, even with the same text", async () => {
    const { root } = await fromStore([
      json({ error: "invalid_reason" }, 400),
      pending,
    ]);
    type(root, REASON);
    await submit(root);
    expect(fieldError(root).invalid).toBe("true");

    await submit(root);

    expect(fieldError(root)).toEqual(NO_ERROR);
  });

  it("takes the place of the notice and the link of the try before", async () => {
    const { root } = await fromStore([new Error("offline")]);
    type(root, REASON);
    await submit(root);

    expect(alertOf(root)).toBeDefined();
    expect(visibleText(root)).toContain(LINK);

    type(root, " ");
    await submit(root);

    expect(fieldError(root).text).toBe("Escreva o motivo do atendimento.");
    expect(alertOf(root)).toBeUndefined();
    expect(visibleText(root)).not.toContain(LINK);
  });
});

describe("sending the opening", () => {
  it("marks the button off while the answer is out", async () => {
    const { root } = await fromStore([pending]);
    type(root, REASON);

    await submit(root);

    expect(buttons(root, OPEN)[0]?.getAttribute("aria-disabled")).toBe("true");
  });

  it("shows no link to the open cases when nothing can have been opened", async () => {
    const { root } = await fromStore([json({}, 403)]);
    type(root, REASON);

    await submit(root);

    expect(alertOf(root)).toBeDefined();
    expect(visibleText(root)).not.toContain(LINK);
  });
});

describe("the store of the case", () => {
  it("says its name was not read when the search does not answer", async () => {
    const { root } = await fromStore([], new Error("offline"));

    expect(byId(root, "caso-loja").textContent).toBe(
      `Loja: nome não lido ${STORE}`
    );
  });

  it("asks for no name without permission to search stores", async () => {
    const { calls, root } = await mount(
      [],
      json({
        ...OWNER,
        capabilities: ["platform:read", "support_case:manage"],
      }),
      undefined,
      screenContext({ screen: "caso-novo", store: STORE })
    );

    expect(buttons(root, OPEN)).toHaveLength(1);
    expect(
      calls.filter((call) => call.path.startsWith("/api/organizations"))
    ).toEqual([]);
  });

  it("gives the focus to the reason once chosen by the search", async () => {
    const { document, root, search } = await mount(
      [storePage()],
      undefined,
      undefined,
      screenContext({ screen: "caso-novo" })
    );
    await search("Loja");

    const pick = allElements(root).find((element) =>
      element.getAttribute("aria-label")?.startsWith("Escolher loja ")
    );
    expect(pick).toBeDefined();
    pick?.click();

    expect(document.activeElement).toBe(byId(root, "motivo"));
  });
});
