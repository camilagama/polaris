import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  type FakeElement,
  visibleText,
} from "./test-dom";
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

/**
 * The focus of the keyboard and screen reader user in "Ver clientes da loja": when the access passes its end the
 * sentence takes the focus only if the focus was on what leaves the screen, and "Voltar" from the review of the end
 * returns to the button that opened it.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199d0d0-0000-7000-8000-0000000000a1";
const NEXT = "0199e0e0-0000-7000-8000-0000000000b2";
const ENDS = "2026-10-28T18:45:00.000Z";
const NOW = "2026-10-28T15:07:00.000Z";
const ACCESS_ENDED = "O acesso acabou.";
const OPERATOR = {
  ...OWNER,
  capabilities: [
    "support_case:manage",
    "tenant_access:grant",
    "tenant_data:read",
  ],
};

const clock = { now: new Date(NOW) };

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
      expiresAt: ENDS,
      id: GRANT,
      principalId: OWNER.principal.id,
      revokedAt: null,
      startsAt: "2026-10-28T14:00:00.000Z",
    },
  ],
});

const page = (next: string | null) =>
  json({
    customers: [
      {
        archived: false,
        email: "m***@e***.br",
        hasNotes: true,
        id: "c1",
        name: "M*** S***",
        phone: "***",
      },
    ],
    next,
  });

const open = (answers: Answer[], who = OPERATOR) => {
  clock.now = new Date(NOW);
  return mount(
    [json(detail()), ...answers],
    json(who),
    () => clock.now,
    screenContext({ id: CASE, screen: "caso" })
  );
};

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

const listed = async (next: string | null = NEXT, who = OPERATOR) => {
  const mounted = await open([page(next)], who);
  await click(mounted.root, "Ver clientes");
  expect(visibleText(mounted.root)).toContain("M*** S***");
  return mounted;
};

const statusOf = (mounted: Mounted): FakeElement => {
  const section = allElements(mounted.root).find(
    (element) => element.getAttribute("aria-labelledby") === "acesso-titulo"
  );
  const status = allElements(section ?? mounted.root).find(
    (element) => element.getAttribute("role") === "status"
  );
  if (status === undefined) {
    throw new Error("no status line");
  }
  return status;
};

const customerCalls = (calls: Call[]) =>
  calls.filter((call) => call.path.includes("/customers"));
const writes = (calls: Call[]) =>
  calls.filter((call) => call.init.method !== "GET");

const expectEndedAndListGone = (mounted: Mounted) => {
  expect(visibleText(mounted.root)).not.toContain("M*** S***");
  expect(buttons(mounted.root, "Carregar mais")).toHaveLength(0);
  expect(buttons(mounted.root, "Ver clientes")).toHaveLength(0);
  expect(visibleText(mounted.root)).toContain(ACCESS_ENDED);
};

describe("the access ends while the focus is on what leaves the screen", () => {
  it.each([
    ["Carregar mais", true],
    ["Atualizar a lista", true],
    ["Encerrar acesso agora", true],
    ["Encerrar acesso agora", false],
    ["Ver clientes", false],
  ])(
    "puts the focus on the sentence when it was on %s (listed: %s)",
    async (label, wasListed) => {
      const mounted = wasListed ? await listed() : await open([]);
      firstButton(mounted.root, label).focus();
      clock.now = new Date(ENDS);
      firstButton(mounted.root, label).click();
      await flush();

      expectEndedAndListGone(mounted);
      expect(mounted.document.activeElement).toBe(statusOf(mounted));
      expect(statusOf(mounted).textContent).toBe(ACCESS_ENDED);
      expect(customerCalls(mounted.calls)).toHaveLength(wasListed ? 1 : 0);
    }
  );

  it("puts the focus on the sentence when it was on the review of the end", async () => {
    const mounted = await listed();
    await click(mounted.root, "Encerrar acesso agora");
    firstButton(mounted.root, "Voltar").focus();
    clock.now = new Date(ENDS);
    mounted.document.dispatch("visibilitychange");

    expectEndedAndListGone(mounted);
    expect(buttons(mounted.root, "Voltar")).toHaveLength(0);
    expect(mounted.document.activeElement).toBe(statusOf(mounted));
  });
});

describe("the access ends while the focus is on the reveal of a customer's field", () => {
  const REVEALER = {
    ...OPERATOR,
    capabilities: [...OPERATOR.capabilities, "pii:reveal"],
  };

  it("puts the focus on the sentence when it was on the menu of the row", async () => {
    const mounted = await listed(NEXT, REVEALER);
    firstButton(mounted.root, "Revelar ▾").focus();
    clock.now = new Date(ENDS);
    mounted.document.dispatch("visibilitychange");

    expectEndedAndListGone(mounted);
    expect(mounted.document.activeElement).toBe(statusOf(mounted));
  });

  it("puts the focus on the sentence when it was on the review of the reveal", async () => {
    const mounted = await listed(NEXT, REVEALER);
    await click(mounted.root, "Revelar ▾");
    await click(mounted.root, "E-mail");
    expect(visibleText(mounted.root)).toContain("Revise antes de revelar");
    firstButton(mounted.root, "Voltar").focus();
    clock.now = new Date(ENDS);
    mounted.document.dispatch("visibilitychange");

    expectEndedAndListGone(mounted);
    expect(mounted.document.activeElement).toBe(statusOf(mounted));
  });
});

describe("the access ends while the focus is outside the panel", () => {
  it("takes the list off, says the same sentence and leaves the focus where it is", async () => {
    const mounted = await listed();
    const outside = mounted.document.createElement("button");
    mounted.document.body.append(outside);
    outside.focus();
    clock.now = new Date(ENDS);
    mounted.document.dispatch("visibilitychange");

    expectEndedAndListGone(mounted);
    expect(statusOf(mounted).textContent).toBe(ACCESS_ENDED);
    expect(mounted.document.activeElement).toBe(outside);
    expect(customerCalls(mounted.calls)).toHaveLength(1);
  });
});

describe("Voltar from the review of the end", () => {
  it.each([
    ["with the list read", true],
    ["without the list", false],
  ])(
    "leaves the focus on Encerrar acesso agora %s, and sends nothing",
    async (_name, wasListed) => {
      const mounted = wasListed ? await listed() : await open([]);
      const reads = customerCalls(mounted.calls).length;
      await click(mounted.root, "Encerrar acesso agora");
      expect(buttons(mounted.root, "Voltar")).toHaveLength(1);
      await click(mounted.root, "Voltar");

      expect(buttons(mounted.root, "Voltar")).toHaveLength(0);
      expect(mounted.document.activeElement).toBe(
        firstButton(mounted.root, "Encerrar acesso agora")
      );
      expect(visibleText(mounted.root)).toContain(
        wasListed ? "M*** S***" : "Ver clientes"
      );
      expect(writes(mounted.calls)).toEqual([]);
      expect(customerCalls(mounted.calls)).toHaveLength(reads);
    }
  );
});
