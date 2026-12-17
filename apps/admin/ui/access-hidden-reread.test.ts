import { describe, expect, it } from "vitest";
import { NOTICE_READ_FAILED } from "./closure-notice-words";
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
const REREAD_FAILED =
  "Não deu para reler o atendimento agora. Releia o atendimento para continuar.";
const SENT = "A ação foi enviada";

const detail = (): SupportCaseDetail => ({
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
  grants: [
    {
      active: true,
      expiresAt: "2026-10-28T18:45:00.000Z",
      id: GRANT,
      principalId: OWNER.principal.id,
      revokedAt: null,
      startsAt: "2026-10-28T14:00:00.000Z",
    },
  ],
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
  return mounted;
};

type Mounted = Awaited<ReturnType<typeof hiddenWith>>;

const firstButton = (root: FakeElement, text: string): FakeElement => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  return target;
};

const shown = (mounted: Mounted) => visibleText(mounted.root);
const writes = (calls: Call[]) =>
  calls.filter((call) => call.init.method !== "GET");
const listenerCounts = (mounted: Mounted) => [
  mounted.document.listenerCount("visibilitychange"),
  mounted.document.defaultView.listeners.get("focus")?.length ?? 0,
];

describe("the access section after the page was hidden", () => {
  it("takes the customers off the screen, asks to read the case again with a button and asks for nothing", async () => {
    const mounted = await hiddenWith([]);
    const before = mounted.calls.length;

    expect(shown(mounted)).not.toContain(CUSTOMER);
    expect(shown(mounted)).toContain(HIDDEN);
    expect(shown(mounted)).not.toContain("Recarregue");
    expect(buttons(mounted.root, REREAD)).toHaveLength(1);
    expect(mounted.calls).toHaveLength(before);
    expect(mounted.queue).toHaveLength(0);
  });

  it("reads the case with one GET and no write, and shows the section as the server says it", async () => {
    const mounted = await hiddenWith([json(detail())]);
    const before = mounted.calls.length;
    firstButton(mounted.root, REREAD).click();
    await flush();

    const sent = mounted.calls.slice(before);
    expect(sent.map((call) => call.path)).toEqual([
      `/api/support-cases/${CASE}`,
    ]);
    expect(writes(sent)).toEqual([]);
    expect(shown(mounted)).not.toContain(HIDDEN);
    expect(shown(mounted)).not.toContain(CUSTOMER);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
    expect(buttons(mounted.root, "Ver clientes")).toHaveLength(1);
    expect(buttons(mounted.root, "Encerrar acesso agora")).toHaveLength(1);
    expect(listenerCounts(mounted)).toEqual([1, 1]);
  });

  it("keeps the button and no customer when the read fails, and the second tap works", async () => {
    const mounted = await hiddenWith([new Error("network"), json(detail())]);
    firstButton(mounted.root, REREAD).click();
    await flush();

    expect(shown(mounted)).toContain(REREAD_FAILED);
    expect(shown(mounted)).not.toContain(SENT);
    expect(shown(mounted)).not.toContain(CUSTOMER);
    expect(buttons(mounted.root, REREAD)).toHaveLength(1);
    expect(buttons(mounted.root, "Ver clientes")).toHaveLength(0);

    const before = mounted.calls.length;
    firstButton(mounted.root, REREAD).click();
    await flush();

    expect(mounted.calls.slice(before)).toHaveLength(1);
    expect(writes(mounted.calls)).toEqual([]);
    expect(buttons(mounted.root, REREAD)).toHaveLength(0);
    expect(buttons(mounted.root, "Ver clientes")).toHaveLength(1);
    expect(shown(mounted)).toContain("Atendimento relido.");
    expect(shown(mounted)).not.toContain("Não deu para reler");
    expect(listenerCounts(mounted)).toEqual([1, 1]);
  });

  it("says the same words when the second tap fails too, and still offers the button", async () => {
    const mounted = await hiddenWith([
      new Error("network"),
      new Error("network"),
    ]);
    firstButton(mounted.root, REREAD).click();
    await flush();
    firstButton(mounted.root, REREAD).click();
    await flush();

    expect(shown(mounted)).toContain(REREAD_FAILED);
    expect(shown(mounted)).not.toContain(SENT);
    expect(shown(mounted)).not.toContain(CUSTOMER);
    expect(buttons(mounted.root, REREAD)).toHaveLength(1);
    expect(buttons(mounted.root, "Ver clientes")).toHaveLength(0);
    expect(writes(mounted.calls)).toEqual([]);
  });
});

describe("the words that ask for a new read", () => {
  it("say Releia, never Recarregue, and match the button", () => {
    expect(NOTICE_READ_FAILED).toContain("Releia o atendimento.");
    expect(NOTICE_READ_FAILED).not.toContain("Recarregue");
  });
});
