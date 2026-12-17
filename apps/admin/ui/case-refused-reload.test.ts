import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons, byId, type FakeElement, visibleText } from "./test-dom";
import {
  type Answer,
  alertOf,
  type Call,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";

/**
 * "Recarregar o atendimento" beside the refusal that says the case is no longer open: suspend, reactivate, give and
 * end a temporary entitlement. Touching it reads the case and sends no command; the other refusals do not offer it.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199c0c0-0000-7000-8000-0000000000a1";
const LABEL = "Recarregar o atendimento";
const SUSPEND_REFUSED = "O atendimento não está mais aberto. Nada foi mudado.";
const GRANT_REFUSED =
  "O atendimento não está aberto ou não é desta loja, ou o pedido não foi aceito. Nada foi mudado.";

const ALL = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "organization:suspend"],
};

function detail(
  overrides: Partial<SupportCaseDetail["case"]> = {}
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
      reason: "Dono pediu ajuda com o estoque",
      resolution: null,
      status: "open",
      ...overrides,
    },
    grants: [],
  };
}

const closedDetail = () =>
  detail({
    closedAt: "2026-10-28T15:00:00.000Z",
    resolution: "Resolvido por telefone",
    status: "closed",
  });

const state = (status: string) => json(diagnostics({ id: STORE, status }));

const withGrant = () =>
  json({
    ...diagnostics({ id: STORE, status: "active" }),
    grants: [
      {
        expiresAt: "2026-11-02T15:00:00.000Z",
        flagValue: null,
        id: GRANT,
        key: "variants.active.max",
        limitValue: 2000,
        revokedAt: null,
        startsAt: "2026-10-28T12:00:00.000Z",
      },
    ],
  });

const refusal = (status: number, error = "x", headers?: HeadersInit) =>
  new Response(JSON.stringify({ error }), {
    headers: { "content-type": "application/json", ...headers },
    status,
  });

const open = (answers: Answer[]) =>
  mount(
    [json(detail()), ...answers],
    json(ALL),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );

type Mounted = Awaited<ReturnType<typeof open>>;

const firstButton = (root: FakeElement, text: string): FakeElement => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  return target;
};

const click = async (root: FakeElement, text: string) => {
  firstButton(root, text).click();
  await flush();
};

const writes = (calls: Call[]) =>
  calls.filter((call) => call.init.method !== "GET");

const offered = (mounted: Mounted) => buttons(mounted.root, LABEL).length;

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

async function suspendRefused(answer: Answer, ...after: Answer[]) {
  const mounted = await open([state("active"), answer, ...after]);
  await click(mounted.root, "Suspender a loja");
  await click(mounted.root, "Confirmar suspensão da loja");
  return mounted;
}

async function grantRefused(answer: Answer, ...after: Answer[]) {
  const mounted = await open([state("active"), answer, ...after]);
  await click(mounted.root, "Dar uma liberação temporária");
  const key = byId(mounted.root, "concessao-chave");
  key.value = "variants.active.max";
  key.dispatch("change");
  byId(mounted.root, "concessao-valor").value = "2000";
  byId(mounted.root, "concessao-horas").value = "48";
  byId(mounted.root, "concessao-motivo").value = "Compensação pela queda";
  await click(mounted.root, "Revisar a liberação temporária");
  await click(mounted.root, "Confirmar liberação temporária");
  return mounted;
}

async function endRefused(answer: Answer, ...after: Answer[]) {
  const mounted = await open([state("active"), withGrant(), answer, ...after]);
  await click(mounted.root, "Ver liberações temporárias em vigor");
  await click(mounted.root, "Encerrar liberação temporária");
  await click(mounted.root, "Confirmar encerramento da liberação temporária");
  return mounted;
}

describe("Suspender e Reativar: o atendimento já fechado", () => {
  it("Suspender com 400 diz a frase, oferece o botão e mantém a revisão com o Confirmar ligado", async () => {
    const mounted = await suspendRefused(refusal(400, "case_not_open"));

    expect(alertOf(mounted.root)?.textContent).toBe(SUSPEND_REFUSED);
    expect(offered(mounted)).toBe(1);
    expect(visibleText(mounted.root)).toContain("Revise antes de suspender");
    expect(
      firstButton(mounted.root, "Confirmar suspensão da loja").getAttribute(
        "aria-disabled"
      )
    ).toBe("false");
  });

  it("Reativar com 400 faz o mesmo", async () => {
    const mounted = await open([state("suspended"), refusal(400)]);
    await click(mounted.root, "Reativar a loja");
    await click(mounted.root, "Confirmar reativação da loja");

    expect(alertOf(mounted.root)?.textContent).toBe(SUSPEND_REFUSED);
    expect(offered(mounted)).toBe(1);
    expect(visibleText(mounted.root)).toContain("Revise antes de reativar");
    expect(
      firstButton(mounted.root, "Confirmar reativação da loja").getAttribute(
        "aria-disabled"
      )
    ).toBe("false");
  });

  it("o toque faz uma leitura do atendimento e nenhum comando; fechado, mostra o fechamento com o foco no título", async () => {
    const mounted = await suspendRefused(refusal(400), json(closedDetail()));
    const before = mounted.calls.length;

    await click(mounted.root, LABEL);

    expect(mounted.calls).toHaveLength(before + 1);
    expect(mounted.calls.at(-1)?.init.method).toBe("GET");
    expect(mounted.calls.at(-1)?.path).toBe(`/api/support-cases/${CASE}`);
    expect(writes(mounted.calls)).toHaveLength(1);
    expect(visibleText(mounted.root)).toContain("Atendimento fechado em");
    expect(offered(mounted)).toBe(0);
    expect(mounted.document.activeElement?.getAttribute("id")).toBe(
      "caso-titulo"
    );
  });

  it("leitura que falha: vale o aviso do atendimento e o botão continua para tentar de novo", async () => {
    const mounted = await suspendRefused(
      refusal(400),
      refusal(503, "admin_not_configured"),
      json(closedDetail())
    );

    await click(mounted.root, LABEL);

    expect(alertOf(mounted.root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(offered(mounted)).toBe(1);
    expect(writes(mounted.calls)).toHaveLength(1);

    await click(mounted.root, LABEL);

    expect(visibleText(mounted.root)).toContain("Atendimento fechado em");
    expect(writes(mounted.calls)).toHaveLength(1);
  });

  it("o botão não faz nada enquanto um comando está em andamento, e sai quando a pessoa confirma de novo", async () => {
    const second = pending();
    const mounted = await suspendRefused(refusal(400), second.answer);
    const button = firstButton(mounted.root, LABEL);

    await click(mounted.root, "Confirmar suspensão da loja");
    const during = mounted.calls.length;
    button.click();
    await flush();

    expect(mounted.calls).toHaveLength(during);
    expect(offered(mounted)).toBe(0);
    second.release(refusal(400));
    await flush();
    expect(offered(mounted)).toBe(1);
  });

  it("o botão sai quando a pessoa recomeça a ação", async () => {
    const mounted = await suspendRefused(refusal(400));

    await click(mounted.root, "Voltar");
    await click(mounted.root, "Suspender a loja");

    expect(offered(mounted)).toBe(0);
  });

  it.each([
    [403, PROBLEM_TEXT.forbidden],
    [404, "Este atendimento não foi encontrado."],
    [401, PROBLEM_TEXT.session],
    [409, PROBLEM_TEXT.conflict],
  ])("a recusa %s não oferece o botão", async (status, sentence) => {
    const mounted = await suspendRefused(refusal(status));

    expect(alertOf(mounted.root)?.textContent).toBe(sentence);
    expect(offered(mounted)).toBe(0);
  });

  it("o limite de consultas não oferece o botão", async () => {
    const mounted = await suspendRefused(
      refusal(429, "rate_limited", { "retry-after": "120" })
    );

    expect(alertOf(mounted.root)?.textContent).toContain("Limite de consultas");
    expect(offered(mounted)).toBe(0);
  });
});

describe("Liberação temporária: o atendimento já fechado", () => {
  it("dar com 400 sem código diz a frase no formulário, oferece o botão, mantém o digitado e o foco no erro", async () => {
    const mounted = await grantRefused(refusal(400));

    expect(byId(mounted.root, "concessao-erro").textContent).toBe(
      GRANT_REFUSED
    );
    expect(offered(mounted)).toBe(1);
    expect(byId(mounted.root, "concessao-motivo").value).toBe(
      "Compensação pela queda"
    );
    expect(byId(mounted.root, "concessao-horas").value).toBe("48");
    expect(mounted.document.activeElement?.getAttribute("id")).toBe(
      "concessao-erro"
    );
  });

  it("o toque no botão do formulário lê o atendimento sem mandar comando e mostra o fechamento", async () => {
    const mounted = await grantRefused(refusal(400), json(closedDetail()));

    await click(mounted.root, LABEL);

    expect(writes(mounted.calls)).toHaveLength(1);
    expect(mounted.calls.at(-1)?.path).toBe(`/api/support-cases/${CASE}`);
    expect(visibleText(mounted.root)).toContain("Atendimento fechado em");
    expect(mounted.document.activeElement?.getAttribute("id")).toBe(
      "caso-titulo"
    );
  });

  it.each(["concessao-motivo", "concessao-horas", "concessao-chave"])(
    "o botão sai junto da frase quando a pessoa mexe em %s",
    async (id) => {
      const mounted = await grantRefused(refusal(400));

      byId(mounted.root, id).dispatch(
        id === "concessao-chave" ? "change" : "input"
      );

      expect(byId(mounted.root, "concessao-erro").textContent).toBe("");
      expect(offered(mounted)).toBe(0);
    }
  );

  it("o botão sai quando a pessoa pede a revisão de novo", async () => {
    const mounted = await grantRefused(refusal(400));

    await click(mounted.root, "Revisar a liberação temporária");

    expect(offered(mounted)).toBe(0);
  });

  it("encerrar com 400 sem código diz a frase, oferece o botão e mantém a revisão", async () => {
    const mounted = await endRefused(refusal(400));

    expect(alertOf(mounted.root)?.textContent).toBe(GRANT_REFUSED);
    expect(offered(mounted)).toBe(1);
    expect(visibleText(mounted.root)).toContain("Revise antes de encerrar");
    expect(
      firstButton(
        mounted.root,
        "Confirmar encerramento da liberação temporária"
      ).getAttribute("aria-disabled")
    ).toBe("false");
  });

  it("o toque depois de encerrar lê o atendimento e não manda DELETE", async () => {
    const mounted = await endRefused(refusal(400), json(closedDetail()));

    await click(mounted.root, LABEL);

    expect(writes(mounted.calls)).toHaveLength(1);
    expect(mounted.calls.at(-1)?.init.method).toBe("GET");
    expect(visibleText(mounted.root)).toContain("Atendimento fechado em");
  });

  it("o botão de encerrar sai quando a pessoa começa outra ação", async () => {
    const mounted = await endRefused(refusal(400));

    await click(mounted.root, "Voltar");
    await click(mounted.root, "Encerrar liberação temporária");

    expect(offered(mounted)).toBe(0);
  });

  it.each([
    ["grant_too_long", "O prazo passa do máximo"],
    ["invalid_reason", "O motivo não foi aceito"],
    ["constructor", GRANT_REFUSED],
  ])(
    "o código %s ao dar: sem botão, exceto o desconhecido",
    async (code, part) => {
      const mounted = await grantRefused(refusal(400, code));

      expect(byId(mounted.root, "concessao-erro").textContent).toContain(part);
      expect(offered(mounted)).toBe(code === "constructor" ? 1 : 0);
    }
  );

  it.each([
    [403, PROBLEM_TEXT.forbidden],
    [404, "Este atendimento não foi encontrado. Nada foi dado."],
    [401, PROBLEM_TEXT.session],
    [
      409,
      "Outra ação ao mesmo tempo mexeu nesta liberação temporária. Tente de novo.",
    ],
  ])("dar com %s não oferece o botão", async (status, sentence) => {
    const mounted = await grantRefused(refusal(status));

    expect(alertOf(mounted.root)?.textContent).toBe(sentence);
    expect(offered(mounted)).toBe(0);
  });

  it.each([
    [403, PROBLEM_TEXT.forbidden],
    [401, PROBLEM_TEXT.session],
    [
      409,
      "Outra ação ao mesmo tempo mexeu nesta liberação temporária. Tente de novo.",
    ],
  ])("encerrar com %s não oferece o botão", async (status, sentence) => {
    const mounted = await endRefused(refusal(status));

    expect(alertOf(mounted.root)?.textContent).toBe(sentence);
    expect(offered(mounted)).toBe(0);
  });
});
