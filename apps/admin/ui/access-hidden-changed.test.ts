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
const NEXT = "0199e0e0-0000-7000-8000-0000000000b2";
const NOW = "2026-10-28T15:07:00.000Z";
const OPERATOR = {
  ...OWNER,
  capabilities: [
    "support_case:manage",
    "tenant_access:grant",
    "tenant_data:read",
  ],
};
const REREAD = "Reler o atendimento";
const HIDDEN = "Releia o atendimento para continuar.";
const CUSTOMER = "M*** S***";
const NO_ACCESS = "O acesso acabou ou não foi dado.";
const CLOSED_WITH_IT = "O atendimento está fechado: o acesso acabou com ele.";

const baseCase = (): SupportCaseDetail["case"] => ({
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
});

const grant = (
  overrides: Partial<SupportCaseDetail["grants"][number]> = {}
): SupportCaseDetail["grants"][number] => ({
  active: true,
  expiresAt: "2026-10-28T18:45:00.000Z",
  id: GRANT,
  principalId: OWNER.principal.id,
  revokedAt: null,
  startsAt: "2026-10-28T14:00:00.000Z",
  ...overrides,
});

const detail = (
  overrides: Partial<SupportCaseDetail> = {}
): SupportCaseDetail => ({
  audit: [],
  case: baseCase(),
  grants: [grant()],
  ...overrides,
});

const expired = (): SupportCaseDetail =>
  detail({
    grants: [grant({ active: false, expiresAt: "2026-10-28T15:00:00.000Z" })],
  });

const ended = (): SupportCaseDetail =>
  detail({
    grants: [grant({ active: false, revokedAt: "2026-10-28T15:03:00.000Z" })],
  });

const closed = (): SupportCaseDetail =>
  detail({
    case: {
      ...baseCase(),
      closedAt: "2026-10-28T15:04:00.000Z",
      resolution: "Resolvido",
      status: "closed",
    },
    grants: [grant({ active: false, revokedAt: "2026-10-28T15:04:00.000Z" })],
  });

const customersPage = () =>
  json({
    customers: [
      {
        archived: false,
        email: "m***@e***.br",
        hasNotes: true,
        id: "c1",
        name: CUSTOMER,
        phone: "***",
      },
    ],
    next: NEXT,
  });

const firstButton = (root: FakeElement, text: string): FakeElement => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  return target;
};

const hiddenWith = async (answers: Answer[]) => {
  const mounted = await mount(
    [json(detail()), customersPage(), ...answers],
    json(OPERATOR),
    () => new Date(NOW),
    screenContext({ id: CASE, screen: "caso" })
  );
  firstButton(mounted.root, "Ver clientes").click();
  await flush();
  expect(visibleText(mounted.root)).toContain(CUSTOMER);
  mounted.document.defaultView.dispatch("pagehide");
  expect(visibleText(mounted.root)).toContain(HIDDEN);
  return mounted;
};

type Mounted = Awaited<ReturnType<typeof hiddenWith>>;

const shown = (mounted: Mounted) => visibleText(mounted.root);
const writes = (calls: Call[]) =>
  calls.filter((call) => call.init.method !== "GET");
const listenerCounts = (mounted: Mounted) => [
  mounted.document.listenerCount("visibilitychange"),
  mounted.document.defaultView.listeners.get("focus")?.length ?? 0,
];

const rereadAndExpectNoAccess = async (mounted: Mounted) => {
  const before = mounted.calls.length;
  firstButton(mounted.root, REREAD).click();
  await flush();

  const sent = mounted.calls.slice(before);
  expect(sent.map((call) => call.path)).toEqual([`/api/support-cases/${CASE}`]);
  expect(writes(sent)).toEqual([]);
  expect(mounted.queue).toHaveLength(0);
  expect(shown(mounted)).not.toContain(CUSTOMER);
  expect(shown(mounted)).not.toContain("clientes lidos");
  expect(shown(mounted)).not.toContain(HIDDEN);
  expect(buttons(mounted.root, REREAD)).toHaveLength(0);
  expect(buttons(mounted.root, "Ver clientes")).toHaveLength(0);
  expect(buttons(mounted.root, "Atualizar a lista")).toHaveLength(0);
  expect(buttons(mounted.root, "Encerrar acesso agora")).toHaveLength(0);
  expect(listenerCounts(mounted)).toEqual([1, 1]);
};

describe("Reler o atendimento when the server says the access is gone", () => {
  it.each([
    ["the access ran out while the page was hidden", expired],
    ["the access was ended while the page was hidden", ended],
  ])(
    "shows no customers and no access buttons when %s",
    async (_name, answer) => {
      const mounted = await hiddenWith([json(answer())]);

      await rereadAndExpectNoAccess(mounted);

      expect(shown(mounted)).toContain(NO_ACCESS);
      expect(buttons(mounted.root, "Dar acesso aos clientes")).toHaveLength(1);
    }
  );

  it("shows no customers and no access buttons when the case was closed while the page was hidden", async () => {
    const mounted = await hiddenWith([json(closed())]);

    await rereadAndExpectNoAccess(mounted);

    expect(shown(mounted)).toContain(NO_ACCESS);
    expect(shown(mounted)).toContain(CLOSED_WITH_IT);
    expect(shown(mounted)).toContain("Atendimento fechado em");
    expect(buttons(mounted.root, "Dar acesso aos clientes")).toHaveLength(0);
  });
});
