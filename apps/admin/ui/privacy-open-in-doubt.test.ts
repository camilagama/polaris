import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons, byId, type FakeElement, visibleText } from "./test-dom";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const OPEN = "Abrir atendimento de privacidade";
const LINK = "Ver os pedidos de dados";
const UNKNOWN =
  "Não deu para confirmar se o atendimento foi aberto. Veja a lista em Pedidos de dados antes de abrir outro.";
const NOT_FOUND = "Esta loja não foi encontrada.";

const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const NAME_FAILURES = [
  ["500", () => json({ error: "internal_error" }, 500), PROBLEM_TEXT.failed],
  [
    "loja fora da lista",
    () => json({ next: null, organizations: [] }, 200),
    NOT_FOUND,
  ],
] as const;

const OPENING_IN_DOUBT = [
  ["conexão caída", () => new Error("offline")],
  ["500", () => json({ error: "internal_error" }, 500)],
] as const satisfies readonly (readonly [string, () => Answer])[];

const heldName = () => {
  let release: (response: Response) => void = () => undefined;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => pending, release };
};

const setup = (opening: Answer) => {
  const name = heldName();
  return {
    mounted: mount(
      [name.answer, opening],
      json(PRIVACY),
      () => NOW,
      screenContext({ screen: "privacidade-novo", store: STORE })
    ),
    name,
  };
};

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

const openButton = (root: FakeElement) => {
  const [button] = buttons(root, OPEN);
  if (button === undefined) {
    throw new Error("no open button");
  }
  return button;
};

const send = async (root: FakeElement) => {
  setValue(root, "privacidade-motivo", "Pedido de exclusão da conta", "input");
  setValue(root, "privacidade-canal", "email", "change");
  setValue(root, "privacidade-tipo", "deletion", "change");
  setValue(root, "privacidade-quem", "data_subject", "change");
  openButton(root).click();
  await flush();
};

const linkShown = (root: FakeElement) =>
  visibleText(byId(root, "privacidade-ver-lista")).includes(LINK);

const posts = (calls: { init: RequestInit }[]) =>
  calls.filter((call) => call.init.method === "POST");

describe("Novo atendimento de privacidade: abertura sem confirmação que não é 503, e o nome da loja falha depois", () => {
  describe.each(OPENING_IN_DOUBT)("abertura com %s", (_cause, opening) => {
    it.each(NAME_FAILURES)(
      "e leitura do nome com %s: o aviso de dúvida, o link e o botão desligado ficam, com um POST só",
      async (_name, failure, nameFailure) => {
        const { mounted, name } = setup(opening());
        const { calls, document, root } = await mounted;

        await send(root);
        const alert = alertOf(root);
        expect(alert?.textContent).toBe(UNKNOWN);
        expect(linkShown(root)).toBe(true);
        expect(document.activeElement).toBe(alert);

        name.release(failure());
        await flush();

        expect(alertOf(root)?.textContent).toBe(UNKNOWN);
        expect(visibleText(root)).not.toContain(nameFailure);
        expect(linkShown(root)).toBe(true);
        expect(openButton(root).getAttribute("aria-disabled")).toBe("true");
        expect(document.activeElement).toBe(alert);

        openButton(root).click();
        await flush();

        expect(posts(calls)).toHaveLength(1);
        expect(alertOf(root)?.textContent).toBe(UNKNOWN);
      }
    );
  });
});
