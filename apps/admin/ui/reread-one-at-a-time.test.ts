import { describe, expect, it } from "vitest";
import { buttons, type FakeElement, visibleText } from "./test-dom";
import {
  type Answer,
  type Call,
  diagnostics,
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
    "organization:suspend",
    "support_case:manage",
    "tenant_access:grant",
    "tenant_data:read",
  ],
};
const REREAD = "Reler o atendimento";
const RELOAD = "Recarregar o atendimento";
const RELOAD_FAILED =
  "A ação foi enviada, mas não deu para reler o atendimento. Releia o atendimento antes de continuar.";
const HIDDEN_REREAD_FAILED =
  "Não deu para reler o atendimento agora. Releia o atendimento para continuar.";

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

const refusal = (status: number, error = "x") =>
  new Response(JSON.stringify({ error }), {
    headers: { "content-type": "application/json" },
    status,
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
const reads = (calls: Call[]) =>
  calls.filter((call) => call.path === `/api/support-cases/${CASE}`);
const ariaDisabled = (mounted: Mounted, text: string) =>
  firstButton(mounted.root, text).getAttribute("aria-disabled");

const giveAccess = async (mounted: Mounted) => {
  await click(mounted.root, "Dar acesso aos clientes");
  await click(mounted.root, "Revisar o acesso");
  await click(mounted.root, "Confirmar acesso");
};

const endAccess = async (mounted: Mounted) => {
  await click(mounted.root, "Encerrar acesso agora");
  await click(mounted.root, "Confirmar encerramento do acesso");
};

const hide = async (answers: Answer[]) => {
  const mounted = await open(answers, [grantRow()]);
  mounted.document.defaultView.dispatch("pagehide");
  return mounted;
};

const afterGrantLost = async (answers: Answer[]) => {
  const mounted = await open([network(), ...answers]);
  await giveAccess(mounted);
  return mounted;
};

const afterEndLost = async (answers: Answer[]) => {
  const mounted = await open([network(), ...answers], [grantRow()]);
  await endAccess(mounted);
  return mounted;
};

const afterGrantRead = async (answers: Answer[]) => {
  const mounted = await open([accessGiven(), ...answers]);
  await giveAccess(mounted);
  return mounted;
};

const afterEndRead = async (answers: Answer[]) => {
  const mounted = await open(
    [json({ revoked: true }), ...answers],
    [grantRow()]
  );
  await endAccess(mounted);
  return mounted;
};

const STARTS = [
  { name: "página escondida", start: hide, text: HIDDEN_REREAD_FAILED },
  {
    name: "acesso dado e a resposta se perdeu",
    start: afterGrantLost,
    text: RELOAD_FAILED,
  },
  {
    name: "acesso encerrado e a resposta se perdeu",
    start: afterEndLost,
    text: RELOAD_FAILED,
  },
] as const;

describe.each(STARTS)("Reler o atendimento: $name", ({ start, text }) => {
  it("dois toques fazem uma leitura só, e o botão fica com aria-disabled até a resposta", async () => {
    const slow = held();
    const mounted = await start([slow.answer, json(detail())]);
    const before = mounted.calls.length;
    const button = firstButton(mounted.root, REREAD);

    button.click();
    await flush();
    button.click();
    await flush();

    expect(mounted.calls).toHaveLength(before + 1);
    expect(reads(mounted.calls.slice(before))).toHaveLength(1);
    expect(button.getAttribute("aria-disabled")).toBe("true");

    slow.settle(json(detail()));
    await flush();

    expect(mounted.calls).toHaveLength(before + 1);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
  });

  it("depois de uma falha o botão volta a funcionar e o toque seguinte lê de novo", async () => {
    const slow = held();
    const mounted = await start([slow.answer, json(detail())]);
    const before = mounted.calls.length;
    const first = firstButton(mounted.root, REREAD);

    first.click();
    await flush();
    first.click();
    await flush();
    slow.settle(network());
    await flush();

    expect(mounted.calls).toHaveLength(before + 1);
    expect(buttons(mounted.root, REREAD)).toHaveLength(1);
    expect(ariaDisabled(mounted, REREAD)).toBeNull();
    expect(visibleText(mounted.root)).toContain(text);

    await click(mounted.root, REREAD);

    expect(mounted.calls).toHaveLength(before + 2);
    expect(reads(mounted.calls.slice(before))).toHaveLength(2);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
  });
});

describe("Reler o atendimento: a releitura falha depois de a ação ter dado certo", () => {
  it("acesso liberado: diz que a ação foi enviada, oferece o botão e nenhum comando sai de novo", async () => {
    const mounted = await afterGrantRead([network(), json(detail())]);

    expect(visibleText(mounted.root)).toContain(RELOAD_FAILED);
    expect(buttons(mounted.root, REREAD)).toHaveLength(1);
    expect(writes(mounted.calls)).toHaveLength(1);

    await click(mounted.root, REREAD);

    expect(writes(mounted.calls)).toHaveLength(1);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
  });

  it("acesso encerrado: diz que a ação foi enviada, oferece o botão e nenhum comando sai de novo", async () => {
    const mounted = await afterEndRead([network(), json(detail())]);

    expect(visibleText(mounted.root)).toContain(RELOAD_FAILED);
    expect(buttons(mounted.root, REREAD)).toHaveLength(1);
    expect(writes(mounted.calls)).toHaveLength(1);

    await click(mounted.root, REREAD);

    expect(writes(mounted.calls)).toHaveLength(1);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
  });

  it("acesso liberado: dois toques no botão fazem uma leitura só", async () => {
    const slow = held();
    const mounted = await afterGrantRead([network(), slow.answer]);
    const before = mounted.calls.length;
    const button = firstButton(mounted.root, REREAD);

    button.click();
    await flush();
    button.click();
    await flush();

    expect(mounted.calls).toHaveLength(before + 1);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    slow.settle(json(detail([grantRow()])));
    await flush();
    expect(mounted.calls).toHaveLength(before + 1);
  });

  it("acesso encerrado: dois toques no botão fazem uma leitura só", async () => {
    const slow = held();
    const mounted = await afterEndRead([network(), slow.answer]);
    const before = mounted.calls.length;
    const button = firstButton(mounted.root, REREAD);

    button.click();
    await flush();
    button.click();
    await flush();

    expect(mounted.calls).toHaveLength(before + 1);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    slow.settle(json(detail()));
    await flush();
    expect(mounted.calls).toHaveLength(before + 1);
  });
});

describe("Recarregar o atendimento: a recusa de atendimento fechado", () => {
  const suspendRefused = async (...answers: Answer[]) => {
    const mounted = await mount(
      [
        json(detail()),
        json(diagnostics({ id: STORE, status: "active" })),
        refusal(400, "case_not_open"),
        ...answers,
      ],
      json({
        ...OWNER,
        capabilities: [...OWNER.capabilities, "organization:suspend"],
      }),
      () => new Date(NOW),
      screenContext({ id: CASE, screen: "caso" })
    );
    await click(mounted.root, "Suspender a loja");
    await click(mounted.root, "Confirmar suspensão da loja");
    return mounted;
  };

  it("dois toques fazem uma leitura só e não mandam comando", async () => {
    const slow = held();
    const mounted = await suspendRefused(slow.answer);
    const before = mounted.calls.length;
    const button = firstButton(mounted.root, RELOAD);

    button.click();
    await flush();
    button.click();
    await flush();

    expect(mounted.calls).toHaveLength(before + 1);
    expect(reads(mounted.calls.slice(before))).toHaveLength(1);
    expect(button.getAttribute("aria-disabled")).toBe("true");

    slow.settle(network());
    await flush();

    expect(mounted.calls).toHaveLength(before + 1);
    expect(writes(mounted.calls)).toHaveLength(1);
  });
});
