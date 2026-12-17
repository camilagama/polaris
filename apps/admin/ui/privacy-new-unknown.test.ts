import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byId,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  alertOf,
  type Call,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const OPEN = "Abrir atendimento de privacidade";
const LINK = "Ver os atendimentos de privacidade";
const UNKNOWN =
  "Não deu para confirmar se o atendimento foi aberto. Veja a lista de atendimentos de privacidade antes de abrir outro.";

const RELOAD = /recarregue/i;

const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const posts = (calls: Call[]) =>
  calls.filter((call) => call.init.method === "POST");

const ready = (answers: Answer[]) =>
  mount(
    [
      json({ next: null, organizations: [{ id: STORE, name: "Loja da Ana" }] }),
      ...answers,
    ],
    json(PRIVACY),
    () => NOW,
    screenContext({ screen: "privacidade-novo", store: STORE })
  );

const setValue = (
  root: FakeElement,
  id: string,
  value: string,
  type: string
) => {
  const field = byId(root, id);
  field.value = value;
  field.dispatch(type);
};

const fill = (root: FakeElement) => {
  setValue(root, "privacidade-motivo", "Pedido de exclusão da conta", "input");
  setValue(root, "privacidade-canal", "email", "change");
  setValue(root, "privacidade-tipo", "deletion", "change");
  setValue(root, "privacidade-quem", "data_subject", "change");
};

const openButton = (root: FakeElement) => {
  const [button] = buttons(root, OPEN);
  if (button === undefined) {
    throw new Error("no open button");
  }
  return button;
};

const listLinks = (root: FakeElement) =>
  byTag(root, "a").filter(
    (link) =>
      link.textContent === LINK &&
      visibleText(link.parent as FakeElement) !== ""
  );

const submit = async (root: FakeElement) => {
  fill(root);
  openButton(root).click();
  await flush();
};

describe("Novo atendimento de privacidade: abertura sem confirmação", () => {
  it.each([
    ["falha de rede", new Error("offline")],
    ["500", json({ error: "internal_error" }, 500)],
    ["503", json({ error: "unavailable" }, 503)],
    ["201 com identificador inválido", json({ id: "nao-e-um-uuid" }, 201)],
  ] as const)(
    "%s: a frase nova, o link para a lista e o botão desligado",
    async (_name, answer) => {
      const mounted = await ready([answer]);
      await submit(mounted.root);
      expect(alertOf(mounted.root)?.textContent).toBe(UNKNOWN);
      expect(alertOf(mounted.root)?.textContent).not.toMatch(RELOAD);
      const links = listLinks(mounted.root);
      expect(links).toHaveLength(1);
      expect(links[0]?.getAttribute("href")).toBe("/privacidade");
      expect(openButton(mounted.root).getAttribute("aria-disabled")).toBe(
        "true"
      );
      expect(mounted.document.activeElement).toBe(alertOf(mounted.root));
      expect(mounted.navigations).toEqual([]);
    }
  );

  it("põe o link logo depois do aviso na ordem do teclado", async () => {
    const mounted = await ready([json({ error: "unavailable" }, 503)]);
    await submit(mounted.root);
    const order = allElements(mounted.root);
    const alert = alertOf(mounted.root);
    const [link] = listLinks(mounted.root);
    expect(alert).toBeDefined();
    expect(link).toBeDefined();
    const alertAt = order.indexOf(alert as FakeElement);
    const linkAt = order.indexOf(link as FakeElement);
    expect(linkAt).toBeGreaterThan(alertAt);
    const between = order
      .slice(alertAt + 1, linkAt)
      .filter((element) =>
        ["a", "button", "input", "select", "textarea"].includes(
          element.tagName.toLowerCase()
        )
      );
    expect(between).toEqual([]);
  });

  it("tocar no botão depois da falha não envia outro pedido", async () => {
    const mounted = await ready([new Error("offline")]);
    await submit(mounted.root);
    openButton(mounted.root).click();
    await flush();
    expect(posts(mounted.calls)).toHaveLength(1);
    expect(listLinks(mounted.root)).toHaveLength(1);
  });

  it.each([
    ["400", json({ error: "invalid_privacy_request" }, 400)],
    ["404", json({ error: "unknown_organization" }, 404)],
  ] as const)("recusa %s: sem link, e o botão volta", async (_name, answer) => {
    const mounted = await ready([answer]);
    await submit(mounted.root);
    expect(alertOf(mounted.root)).toBeDefined();
    expect(visibleText(mounted.root)).not.toContain(LINK);
    expect(listLinks(mounted.root)).toEqual([]);
    expect(openButton(mounted.root).getAttribute("aria-disabled")).toBe(
      "false"
    );
  });
});
