import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  buttons,
  byId,
  byTag,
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
} from "./test-page";
import type { SupportCaseDetail } from "./types";

/**
 * The screen of one case: what each fact and each access says, what stays of a resolution form that was left or
 * refused, and which of two reads of the case paints the screen.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const CONFIRM = "Confirmar o fechamento do atendimento";

function detail(
  overrides: Partial<SupportCaseDetail["case"]> = {},
  grants: SupportCaseDetail["grants"] = []
): SupportCaseDetail {
  return {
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
      reason: "Dono pediu ajuda",
      resolution: null,
      status: "open",
      ...overrides,
    },
    grants,
  };
}

const closed = () =>
  detail({ closedAt: "2026-10-28T15:05:00.000Z", status: "closed" });

const open = (answers: Answer[] = [], body: unknown = detail()) =>
  mount(
    [json(body), ...answers],
    undefined,
    undefined,
    screenContext({ id: CASE, screen: "caso" })
  );

const button = (root: FakeElement, text: string): FakeElement => {
  const [found] = buttons(root, text);
  if (found === undefined) {
    throw new Error(`no button "${text}"`);
  }
  return found;
};

const click = async (root: FakeElement, text: string) => {
  button(root, text).click();
  await flush();
};

async function reviewClose(root: FakeElement, resolution: string) {
  await click(root, "Fechar atendimento");
  byId(root, "resolucao").value = resolution;
  await click(root, "Revisar o fechamento");
}

function factOf(root: FakeElement, label: string): string | undefined {
  const term = byTag(root, "dt").find((item) => item.textContent === label);
  return term?.parent?.querySelector("dd")?.textContent;
}

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

describe("the facts of a case", () => {
  it("keeps the link to the store apart from the store's ID", async () => {
    const { root } = await open();

    expect(factOf(root, "Loja")).toBe(`Loja da Ana ${STORE} Ver loja`);
  });

  it.each([
    ["the operator who reads it", OWNER.principal.id, "Você"],
    ["someone else", "0199a0a0-0000-7000-8000-000000000002", "Outro operador"],
  ])("says who opened a case opened by %s", async (_who, openedBy, said) => {
    const { root } = await open([], detail({ openedBy }));

    expect(factOf(root, "Aberto por")).toBe(said);
  });

  it("shows the context of a support case, and never that of a privacy case", async () => {
    const context = "Chamado 42";
    const support = await open([], detail({ context }));
    const privacy = await open([], detail({ context, kind: "privacy" }));

    expect(factOf(support.root, "Contexto")).toBe(context);
    expect(factOf(privacy.root, "Motivo")).toContain("pedido de dados");
    expect(factOf(privacy.root, "Contexto")).toBeUndefined();
  });

  it("says an access that ran out is expired, and only a running one is active", async () => {
    const grant = {
      expiresAt: "2026-10-28T14:30:00.000Z",
      principalId: OWNER.principal.id,
      revokedAt: null,
      startsAt: "2026-10-28T14:00:00.000Z",
    };
    const { root } = await open(
      [],
      detail({}, [
        { ...grant, active: false, id: "grant-1" },
        { ...grant, active: true, id: "grant-2" },
      ])
    );

    const lines = byTag(root, "li")
      .map((item) => item.textContent)
      .filter((text) => text.startsWith("Acesso temporário"));
    expect(lines).toHaveLength(2);
    expect(lines[0]?.endsWith(": vencido.")).toBe(true);
    expect(lines[1]?.endsWith(": ativo.")).toBe(true);
  });
});

describe("reading the case", () => {
  it("takes the loading line away once the case is shown", async () => {
    const { root } = await open();

    expect(factOf(root, "Estado")).toBeDefined();
    expect(visibleText(root)).not.toContain("Carregando o atendimento");
  });

  it("says the Admin failed when the answer has no list of accesses", async () => {
    const { grants: _grants, ...body } = detail();

    const { root } = await open([], body);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
  });

  it("keeps the newer of two reads when the older one answers last", async () => {
    const older = pending();
    const newer = pending();
    const { root } = await open([json({}, 503), older.answer, newer.answer]);
    await reviewClose(root, "");
    await click(root, CONFIRM);

    await click(root, "Recarregar o atendimento");
    await click(root, "Recarregar o atendimento");
    newer.release(json(closed()));
    await flush();
    older.release(json(detail()));
    await flush();

    expect(visibleText(root)).toContain("Atendimento fechado em");
    expect(buttons(root, "Fechar atendimento")).toHaveLength(0);
  });
});

describe("the resolution form", () => {
  const tooLong = "a".repeat(501);

  it("gives the focus back to Fechar atendimento on Cancelar", async () => {
    const { document, root } = await open();

    await click(root, "Fechar atendimento");
    await click(root, "Cancelar");

    expect(document.activeElement).toBe(button(root, "Fechar atendimento"));
  });

  it("opens clean again after a refused text was cancelled", async () => {
    const { root } = await open();
    await reviewClose(root, tooLong);
    expect(byId(root, "resolucao").getAttribute("aria-invalid")).toBe("true");

    await click(root, "Cancelar");
    await click(root, "Fechar atendimento");

    expect(byId(root, "resolucao-erro").textContent).toBe("");
    expect(byId(root, "resolucao").getAttribute("aria-invalid")).toBeNull();
  });

  it("takes the focus to the field that was refused", async () => {
    const { document, root } = await open();
    await click(root, "Fechar atendimento");
    byId(root, "resolucao").value = tooLong;
    button(root, "Revisar o fechamento").focus();

    await click(root, "Revisar o fechamento");

    expect(document.activeElement).toBe(byId(root, "resolucao"));
  });

  it("takes the refusal away as soon as the text is changed", async () => {
    const { root } = await open();
    await reviewClose(root, tooLong);
    expect(byId(root, "resolucao").getAttribute("aria-invalid")).toBe("true");

    byId(root, "resolucao").value = "Resolvido";
    byId(root, "resolucao").dispatch("input");

    expect(byId(root, "resolucao-erro").textContent).toBe("");
    expect(byId(root, "resolucao").getAttribute("aria-invalid")).toBeNull();
  });
});

describe("a close the server did not take", () => {
  it("turns Confirmar and Voltar on again after a 403", async () => {
    const { root } = await open([json({}, 403)]);
    await reviewClose(root, "");

    await click(root, CONFIRM);

    for (const text of [CONFIRM, "Voltar"]) {
      expect(buttons(root, text)[0]?.getAttribute("aria-disabled")).toBe(
        "false"
      );
    }
  });

  it("takes the closing line away when the resolution is refused (400)", async () => {
    const { root } = await open([json({}, 400)]);
    await reviewClose(root, "Resolvido");

    await click(root, CONFIRM);

    expect(byId(root, "resolucao-erro").textContent).toContain(
      "A resolução não foi aceita"
    );
    expect(visibleText(root)).not.toContain("Fechando o atendimento");
  });
});
