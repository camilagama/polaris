import { describe, expect, it } from "vitest";
import { buttons, type FakeElement, visibleText } from "./test-dom";
import {
  type Answer,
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
const OTHER_GRANT = "0199d0d0-0000-7000-8000-0000000000b2";
const NOW = "2026-10-28T15:07:00.000Z";
const SHORT_ENDS = "2026-10-28T15:12:00.000Z";
const AFTER_ENDS = "2026-10-28T15:13:00.000Z";
const OTHER_ENDS = "2026-10-28T18:45:00.000Z";
const OPERATOR = {
  ...OWNER,
  capabilities: [
    "support_case:manage",
    "tenant_access:grant",
    "tenant_data:read",
  ],
};
const REREAD = "Reler o atendimento";
const ENDED_SENTENCE = "Acesso dado. O acesso acabou.";

type Grant = SupportCaseDetail["grants"][number];

const grantRow = (overrides: Partial<Grant> = {}): Grant => ({
  active: true,
  expiresAt: SHORT_ENDS,
  id: GRANT,
  principalId: OWNER.principal.id,
  revokedAt: null,
  startsAt: NOW,
  ...overrides,
});

const detail = (grants: Grant[]): SupportCaseDetail => ({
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
      expiresAt: SHORT_ENDS,
      id: GRANT,
      organizationId: STORE,
      startsAt: NOW,
    },
    201
  );

const network = () => new Error("network");

const open = (answers: Answer[], clock: { at: Date }) =>
  mount(
    [json(detail([])), ...answers],
    json(OPERATOR),
    () => clock.at,
    screenContext({ id: CASE, screen: "caso" })
  );

type Mounted = Awaited<ReturnType<typeof open>>;

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.click();
  await flush();
};

const giveAccess = async (mounted: Mounted) => {
  await click(mounted.root, "Dar acesso aos clientes");
  await click(mounted.root, "Revisar o acesso");
  await click(mounted.root, "Confirmar acesso");
};

const shown = (mounted: Mounted) => visibleText(mounted.root);

describe("a releitura que se segue a um acesso dado e acaba depois do prazo", () => {
  it("o prazo passou antes da releitura: diz que o acesso acabou, sem horário e sem Ver clientes", async () => {
    const clock = { at: new Date(NOW) };
    const mounted = await open(
      [accessGiven(), network(), json(detail([grantRow()]))],
      clock
    );
    await giveAccess(mounted);
    clock.at = new Date(AFTER_ENDS);
    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(ENDED_SENTENCE);
    expect(shown(mounted)).not.toContain("Acaba em");
    expect(shown(mounted)).not.toContain("Use Ver clientes");
    expect(buttons(mounted.root, "Ver clientes")).toHaveLength(0);
  });

  it("o servidor já não lista o acesso como ativo: diz que o acesso acabou", async () => {
    const clock = { at: new Date(NOW) };
    const mounted = await open(
      [accessGiven(), network(), json(detail([grantRow({ active: false })]))],
      clock
    );
    await giveAccess(mounted);
    clock.at = new Date(AFTER_ENDS);
    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(ENDED_SENTENCE);
    expect(shown(mounted)).not.toContain("Acaba em");
    expect(buttons(mounted.root, "Ver clientes")).toHaveLength(0);
  });

  it("o acesso sumiu da lista do atendimento: diz que o acesso acabou", async () => {
    const clock = { at: new Date(NOW) };
    const mounted = await open(
      [accessGiven(), network(), json(detail([]))],
      clock
    );
    await giveAccess(mounted);
    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain(ENDED_SENTENCE);
    expect(shown(mounted)).not.toContain("Acaba em");
  });

  it("a releitura antes do prazo: a frase de sempre", async () => {
    const clock = { at: new Date(NOW) };
    const mounted = await open(
      [accessGiven(), network(), json(detail([grantRow()]))],
      clock
    );
    await giveAccess(mounted);
    await click(mounted.root, REREAD);

    expect(shown(mounted)).toContain("Acesso dado. Acaba em");
    expect(shown(mounted)).toContain("Use Ver clientes para ler a lista.");
    expect(shown(mounted)).not.toContain(ENDED_SENTENCE);
  });

  it("a releitura boa na hora: a frase de sempre", async () => {
    const clock = { at: new Date(NOW) };
    const mounted = await open(
      [accessGiven(), json(detail([grantRow()]))],
      clock
    );
    await giveAccess(mounted);

    expect(shown(mounted)).toContain("Acesso dado. Acaba em");
    expect(shown(mounted)).toContain("Use Ver clientes para ler a lista.");
    expect(shown(mounted)).not.toContain(ENDED_SENTENCE);
  });

  it("outro acesso da mesma pessoa ainda ativo: só o acesso dado conta", async () => {
    const clock = { at: new Date(NOW) };
    const other = grantRow({ expiresAt: OTHER_ENDS, id: OTHER_GRANT });
    const ended = await open(
      [
        accessGiven(),
        network(),
        json(detail([other, grantRow({ active: false })])),
      ],
      clock
    );
    await giveAccess(ended);
    clock.at = new Date(AFTER_ENDS);
    await click(ended.root, REREAD);

    expect(shown(ended)).toContain(ENDED_SENTENCE);
    expect(shown(ended)).not.toContain("Outro acesso");

    const stillValid = await open(
      [accessGiven(), network(), json(detail([other, grantRow()]))],
      { at: new Date(NOW) }
    );
    await giveAccess(stillValid);
    await click(stillValid.root, REREAD);

    expect(shown(stillValid)).toContain("Acesso dado. Acaba em");
    expect(shown(stillValid)).not.toContain(ENDED_SENTENCE);
  });
});
