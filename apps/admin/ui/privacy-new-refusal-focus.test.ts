import { describe, expect, it } from "vitest";
import { buttons, byId, type FakeElement } from "./test-dom";
import { alertOf, flush, json, mount, OWNER, screenContext } from "./test-page";

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const OPEN = "Abrir atendimento de privacidade";
const REFUSED =
  "O atendimento não foi aberto: confira o motivo, as três listas, a data de recebimento (até hoje, no máximo um ano atrás) e a nota.";

const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const NAME_FAILURES = [
  ["500", () => json({ error: "internal_error" }, 500)],
  ["loja fora da lista", () => json({ next: null, organizations: [] }, 200)],
] as const;

const held = () => {
  let release: (response: Response) => void = () => undefined;
  const pending = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => pending, release };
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

const refuseOpening = async (name: ReturnType<typeof held>) => {
  const post = held();
  const { root, document } = await mount(
    [name.answer, post.answer],
    json(PRIVACY),
    () => NOW,
    screenContext({ screen: "privacidade-novo", store: STORE })
  );
  setValue(root, "privacidade-motivo", "Pedido de exclusão da conta", "input");
  setValue(root, "privacidade-canal", "email", "change");
  setValue(root, "privacidade-tipo", "deletion", "change");
  setValue(root, "privacidade-quem", "data_subject", "change");
  const [button] = buttons(root, OPEN);
  if (button === undefined) {
    throw new Error("no open button");
  }
  button.click();
  await flush();
  post.release(json({ error: "invalid_privacy_request" }, 400));
  await flush();
  return { document, root };
};

describe("Novo atendimento de privacidade: leitura tardia do nome depois da recusa", () => {
  it.each(NAME_FAILURES)(
    "leitura do nome com %s: o foco continua no aviso da recusa",
    async (_label, failure) => {
      const name = held();
      const { document, root } = await refuseOpening(name);
      const alert = alertOf(root);
      expect(alert?.textContent).toBe(REFUSED);
      expect(document.activeElement).toBe(alert);
      name.release(failure());
      await flush();
      expect(alertOf(root)?.textContent).toBe(REFUSED);
      expect(document.activeElement).toBe(alert);
    }
  );

  it.each(NAME_FAILURES)(
    "leitura do nome com %s: o foco que a pessoa levou ao motivo para corrigir não sai de lá",
    async (_label, failure) => {
      const name = held();
      const { document, root } = await refuseOpening(name);
      const reason = byId(root, "privacidade-motivo");
      reason.focus();
      expect(document.activeElement).toBe(reason);
      name.release(failure());
      await flush();
      expect(alertOf(root)?.textContent).toBe(REFUSED);
      expect(document.activeElement).toBe(reason);
    }
  );
});
