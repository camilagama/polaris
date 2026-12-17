import { describe, expect, it } from "vitest";
import { buttons, type FakeElement, visibleText } from "./test-dom";
import {
  type Answer,
  type Call,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199d0d0-0000-7000-8000-0000000000a1";
const NOW = "2026-10-28T15:07:00.000Z";
const ENDS = "2026-10-28T18:45:00.000Z";
const OPERATOR = {
  ...OWNER,
  capabilities: [
    "support_case:manage",
    "tenant_access:grant",
    "tenant_data:read",
  ],
};
const REREAD = "Reler o atendimento";
const RELOAD_FAILED =
  "A ação foi enviada, mas não deu para reler o atendimento. Releia o atendimento antes de continuar.";
const GIVEN = "Acesso dado. Acaba em";
const ENDED = "Acesso encerrado. A lista de clientes saiu da tela.";
const ACCESS_UNKNOWN =
  "Não deu para confirmar se o acesso foi dado. Releia o atendimento antes de tentar de novo.";
const END_UNKNOWN =
  "Não deu para confirmar se o acesso foi encerrado. Releia o atendimento antes de tentar de novo.";

type Grant = SupportCaseDetail["grants"][number];

const grantRow = (): Grant => ({
  active: true,
  expiresAt: ENDS,
  id: GRANT,
  principalId: OWNER.principal.id,
  revokedAt: null,
  startsAt: "2026-10-28T14:00:00.000Z",
});

const detail = (grants: Grant[] = []): SupportCaseDetail => ({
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
    reason: "Dono não acha um cliente",
    resolution: null,
    status: "open",
  },
  grants,
});

const accessGiven = () =>
  json(
    {
      caseId: CASE,
      expiresAt: ENDS,
      id: GRANT,
      organizationId: STORE,
      startsAt: NOW,
    },
    201
  );

const customersPage = () =>
  json({
    customers: [
      {
        archived: false,
        email: "m***@e***.br",
        hasNotes: false,
        id: "c1",
        name: "M*** S***",
        phone: "***",
      },
    ],
    next: null,
  });

const network = () => new Error("network");

function held() {
  let settle: (outcome: Response | Error) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve, reject) => {
      settle = (outcome) => {
        if (outcome instanceof Error) {
          reject(outcome);
        } else {
          resolve(outcome);
        }
      };
    });
  return { answer, settle: (outcome: Response | Error) => settle(outcome) };
}

const open = (answers: Answer[], grants: Grant[] = []) =>
  mount(
    [json(detail(grants)), ...answers],
    json(OPERATOR),
    () => new Date(NOW),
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

const giveAccess = async (mounted: Mounted) => {
  await click(mounted.root, "Dar acesso aos clientes");
  await click(mounted.root, "Revisar o acesso");
  await click(mounted.root, "Confirmar acesso");
};

const endAccess = async (mounted: Mounted) => {
  await click(mounted.root, "Encerrar acesso agora");
  await click(mounted.root, "Confirmar encerramento do acesso");
};

const shown = (mounted: Mounted) => visibleText(mounted.root);

describe("a releitura que dá certo depois de falhar diz como a ação terminou", () => {
  it("acesso dado: a frase do acesso aparece e a de falha sai", async () => {
    const mounted = await open([
      accessGiven(),
      network(),
      json(detail([grantRow()])),
    ]);
    await giveAccess(mounted);

    expect(shown(mounted)).toContain(RELOAD_FAILED);

    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(GIVEN);
    expect(shown(mounted)).not.toContain(RELOAD_FAILED);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
    expect(writes(mounted.calls)).toHaveLength(1);
  });

  it("acesso encerrado: a frase do encerramento aparece e a de falha sai", async () => {
    const mounted = await open(
      [json({ revoked: true }), network(), json(detail())],
      [grantRow()]
    );
    await endAccess(mounted);

    expect(shown(mounted)).toContain(RELOAD_FAILED);

    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(ENDED);
    expect(shown(mounted)).not.toContain(RELOAD_FAILED);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
    expect(writes(mounted.calls)).toHaveLength(1);
  });

  it("duas falhas e depois sucesso: a falha aparece nas falhas, a frase original no fim, e nenhum comando sai de novo", async () => {
    const mounted = await open([
      accessGiven(),
      network(),
      network(),
      json(detail([grantRow()])),
    ]);
    await giveAccess(mounted);
    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(RELOAD_FAILED);
    expect(shown(mounted)).not.toContain(GIVEN);
    expect(buttons(mounted.root, REREAD)).toHaveLength(1);

    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(GIVEN);
    expect(shown(mounted)).not.toContain(RELOAD_FAILED);
    expect(writes(mounted.calls)).toHaveLength(1);
  });

  it("encerramento com duas falhas e depois sucesso: a frase do encerramento no fim", async () => {
    const mounted = await open(
      [json({ revoked: true }), network(), network(), json(detail())],
      [grantRow()]
    );
    await endAccess(mounted);
    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(RELOAD_FAILED);

    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(ENDED);
    expect(shown(mounted)).not.toContain(RELOAD_FAILED);
    expect(writes(mounted.calls)).toHaveLength(1);
  });
});

describe("a resposta perdida mantém a frase da dúvida depois de uma releitura que falhou", () => {
  it("acesso dado e resposta perdida", async () => {
    const mounted = await open([
      network(),
      network(),
      json(detail([grantRow()])),
    ]);
    await giveAccess(mounted);

    expect(shown(mounted)).toContain(ACCESS_UNKNOWN);

    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(RELOAD_FAILED);

    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(ACCESS_UNKNOWN);
    expect(shown(mounted)).not.toContain(RELOAD_FAILED);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
    expect(writes(mounted.calls)).toHaveLength(1);
  });

  it("acesso encerrado e resposta perdida", async () => {
    const mounted = await open(
      [network(), network(), json(detail([grantRow()]))],
      [grantRow()]
    );
    await endAccess(mounted);

    expect(shown(mounted)).toContain(END_UNKNOWN);

    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(RELOAD_FAILED);

    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(END_UNKNOWN);
    expect(shown(mounted)).not.toContain(RELOAD_FAILED);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
    expect(writes(mounted.calls)).toHaveLength(1);
  });
});

describe("o botão de reler fica com aria-disabled até a própria leitura responder", () => {
  it("uma leitura de clientes que termina no meio não o reabre", async () => {
    const slow = held();
    const mounted = await open(
      [network(), slow.answer, customersPage()],
      [grantRow()]
    );
    await endAccess(mounted);
    const button = firstButton(mounted.root, REREAD);

    button.click();
    await flush();

    expect(button.getAttribute("aria-disabled")).toBe("true");

    await click(mounted.root, "Ver clientes");

    expect(shown(mounted)).toContain("Clientes lidos.");
    expect(button.getAttribute("aria-disabled")).toBe("true");

    slow.settle(json(detail([grantRow()])));
    await flush();

    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
  });
});
