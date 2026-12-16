import { describe, expect, it } from "vitest";
import { buttons, byId, type FakeElement } from "./test-dom";
import {
  type Call,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { ClosedSupportCase, SupportCaseDetail } from "./types";

/**
 * The resolution field of Fechar atendimento counts and limits as the other reason fields do: no native `maxlength`
 * (which counts UTF-16 units and cuts pasted text without saying), the counter and the refusal count characters as a
 * person does, and the spaces around the text count for neither, because the check and the sent text trim them.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const CONTEXT = screenContext({ id: CASE, screen: "caso" });
const EMOJI = "😀";

const OPEN_CASE: SupportCaseDetail = {
  audit: [],
  case: {
    closedAt: null,
    context: null,
    id: CASE,
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    openedBy: OWNER.principal.id,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu ajuda com o estoque",
    resolution: null,
    status: "open",
  },
  grants: [],
};

const CLOSED_ANSWER: ClosedSupportCase = {
  changed: true,
  id: CASE,
  status: "closed",
};

const bodyOf = (call: Call | undefined) =>
  JSON.parse(String(call?.init.body ?? "null"));

async function openForm() {
  const mounted = await mount(
    [json(OPEN_CASE), json(CLOSED_ANSWER), json(OPEN_CASE)],
    undefined,
    undefined,
    CONTEXT
  );
  buttons(mounted.root, "Fechar atendimento")[0]?.click();
  return mounted;
}

function type(root: FakeElement, text: string) {
  const field = byId(root, "resolucao");
  field.value = text;
  field.dispatch("input");
}

const counterOf = (root: FakeElement) =>
  byId(root, "resolucao-contador").textContent;

describe("the resolution of Fechar atendimento counts and limits like the other reason fields", () => {
  it("has no native maxlength on the field", async () => {
    const { root } = await openForm();

    expect(byId(root, "resolucao").getAttribute("maxlength")).toBeNull();
  });

  it("lets 500 emoji in and sends them whole", async () => {
    const { calls, root } = await openForm();

    type(root, EMOJI.repeat(500));
    expect(counterOf(root)).toBe("500 de 500 caracteres");
    buttons(root, "Revisar o fechamento")[0]?.click();
    buttons(root, "Confirmar o fechamento do atendimento")[0]?.click();
    await flush();

    expect(bodyOf(calls[2])).toEqual({ resolution: EMOJI.repeat(500) });
  });

  it("refuses 501 emoji on the field, with no request, and the counter says 501", async () => {
    const { calls, root } = await openForm();

    type(root, EMOJI.repeat(501));
    expect(counterOf(root)).toBe("501 de 500 caracteres");
    buttons(root, "Revisar o fechamento")[0]?.click();
    await flush();

    expect(byId(root, "resolucao-erro").textContent).toBe(
      "A resolução aceita até 500 caracteres."
    );
    expect(buttons(root, "Confirmar o fechamento do atendimento")).toHaveLength(
      0
    );
    expect(calls).toHaveLength(2);
  });

  it("counts the text that will be sent, without the spaces around it", async () => {
    const { calls, root } = await openForm();

    type(root, `  ${EMOJI.repeat(500)}  `);
    expect(counterOf(root)).toBe("500 de 500 caracteres");
    buttons(root, "Revisar o fechamento")[0]?.click();
    buttons(root, "Confirmar o fechamento do atendimento")[0]?.click();
    await flush();

    expect(bodyOf(calls[2])).toEqual({ resolution: EMOJI.repeat(500) });
  });

  it("counts only spaces as zero characters", async () => {
    const { root } = await openForm();

    type(root, "     ");

    expect(counterOf(root)).toBe("0 de 500 caracteres");
  });

  it("keeps the text and the right counter when going back from the review", async () => {
    const { root } = await openForm();

    type(root, ` ação ${EMOJI} `);
    buttons(root, "Revisar o fechamento")[0]?.click();
    buttons(root, "Voltar")[0]?.click();

    expect(byId(root, "resolucao").value).toBe(` ação ${EMOJI} `);
    expect(counterOf(root)).toBe("6 de 500 caracteres");
  });
});
