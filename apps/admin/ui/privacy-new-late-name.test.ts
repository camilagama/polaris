import { describe, expect, it } from "vitest";
import { buttons, byId, type FakeElement, visibleText } from "./test-dom";
import { alertOf, flush, json, mount, OWNER, screenContext } from "./test-page";

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const OPEN = "Abrir atendimento de privacidade";
const LINK = "Ver os pedidos de dados";
const UNKNOWN =
  "Não deu para confirmar se o atendimento foi aberto. Veja a lista em Pedidos de dados antes de abrir outro.";
const PROGRESS = "Abrindo o atendimento de privacidade…";
const REFUSED =
  "O atendimento não foi aberto: confira o motivo, as três listas, a data de recebimento (até hoje, no máximo um ano atrás) e a nota.";
const NOT_FOUND = "Esta loja não foi encontrada.";
const READ_FAILED =
  "Erro no Admin. Tente de novo; se continuar, avise a engenharia.";

const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

interface Gate {
  answer: () => Promise<Response>;
  release: (response: Response) => void;
}

const gate = (): Gate => {
  let release: (response: Response) => void = () => undefined;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => pending, release };
};

const NAME_FAILURES = [
  ["500", () => json({ error: "internal_error" }, 500), READ_FAILED],
  [
    "loja fora da lista",
    () => json({ next: null, organizations: [] }, 200),
    NOT_FOUND,
  ],
] as const;

const setup = () => {
  const name = gate();
  const post = gate();
  return {
    mounted: mount(
      [name.answer, post.answer],
      json(PRIVACY),
      () => NOW,
      screenContext({ screen: "privacidade-novo", store: STORE })
    ),
    name,
    post,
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

const send = async (root: FakeElement) => {
  fill(root);
  openButton(root).click();
  await flush();
};

const linkShown = (root: FakeElement) =>
  visibleText(byId(root, "privacidade-ver-lista")).includes(LINK);

describe("Novo atendimento de privacidade: a leitura do nome chega depois do envio", () => {
  it.each(NAME_FAILURES)(
    "abertura sem confirmação e leitura do nome com %s: aviso, link e botão ficam, e o foco não muda",
    async (_name, failure) => {
      const { mounted, name, post } = setup();
      const { root, document } = await mounted;
      await send(root);
      post.release(json({ error: "unavailable" }, 503));
      await flush();
      const alert = alertOf(root);
      expect(alert?.textContent).toBe(UNKNOWN);
      expect(document.activeElement).toBe(alert);
      name.release(failure());
      await flush();
      expect(alertOf(root)?.textContent).toBe(UNKNOWN);
      expect(linkShown(root)).toBe(true);
      expect(openButton(root).getAttribute("aria-disabled")).toBe("true");
      expect(document.activeElement).toBe(alert);
    }
  );

  it.each(NAME_FAILURES)(
    "leitura do nome com %s durante o envio: o texto de andamento fica",
    async (_name, failure) => {
      const { mounted, name, post } = setup();
      const { root } = await mounted;
      await send(root);
      expect(visibleText(root)).toContain(PROGRESS);
      name.release(failure());
      await flush();
      expect(visibleText(root)).toContain(PROGRESS);
      expect(alertOf(root)).toBeUndefined();
      post.release(json({ error: "unavailable" }, 503));
      await flush();
      expect(alertOf(root)?.textContent).toBe(UNKNOWN);
    }
  );

  it.each(NAME_FAILURES)(
    "recusa e depois leitura do nome com %s: o aviso da recusa fica e o botão volta",
    async (_name, failure) => {
      const { mounted, name, post } = setup();
      const { root } = await mounted;
      await send(root);
      post.release(json({ error: "invalid_privacy_request" }, 400));
      await flush();
      name.release(failure());
      await flush();
      expect(alertOf(root)?.textContent).toBe(REFUSED);
      expect(openButton(root).getAttribute("aria-disabled")).toBe("false");
    }
  );

  it.each(NAME_FAILURES)(
    "leitura do nome com %s antes do envio: o aviso aparece",
    async (_name, failure, text) => {
      const { mounted, name } = setup();
      const { root } = await mounted;
      name.release(failure());
      await flush();
      expect(alertOf(root)?.textContent).toBe(text);
    }
  );

  it("o nome lido depois do envio continua a aparecer na linha da loja", async () => {
    const { mounted, name } = setup();
    const { root } = await mounted;
    await send(root);
    name.release(
      json({ next: null, organizations: [{ id: STORE, name: "Loja da Ana" }] })
    );
    await flush();
    expect(visibleText(byId(root, "privacidade-loja"))).toContain(
      "Loja da Ana"
    );
  });
});
