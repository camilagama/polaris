import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons, byTag, type FakeElement, visibleText } from "./test-dom";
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
import { REVEAL_UNKNOWN } from "./views/reveal";

/** Revealing around the menu and the notice: a failure that arrives late, a conflict and the menu of each row. */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const C1 = "0199c1c1-0000-7000-8000-000000000001";
const C2 = "0199c1c1-0000-7000-8000-000000000002";
const C3 = "0199c1c1-0000-7000-8000-000000000003";
const OPEN_MENU = "Revelar ▾";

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
      id: "0199d0d0-0000-7000-8000-0000000000a1",
      principalId: OWNER.principal.id,
      revokedAt: null,
      startsAt: "2026-10-28T14:00:00.000Z",
    },
  ],
});

const customer = (name: string, id: string) => ({
  archived: false,
  email: "m***@e***.br",
  hasNotes: true,
  id,
  name,
  phone: "***",
});

const customersPage = (next: string | null = null) =>
  json({
    customers: [customer("M*** S***", C1), customer("S*** L***", C2)],
    next,
  });

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

async function open(answers: Answer[], next: string | null = null) {
  const mounted = await mount(
    [json(detail()), customersPage(next), ...answers],
    json({
      ...OWNER,
      capabilities: [
        "pii:reveal",
        "support_case:manage",
        "tenant_access:grant",
        "tenant_data:read",
      ],
    }),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );
  const click = async (text: string, index = 0) => {
    const target = buttons(mounted.root, text)[index];
    if (target === undefined) {
      throw new Error(`no button ${text} at ${index}`);
    }
    target.click();
    await flush();
  };
  await click("Ver clientes");
  const row = (name: string) =>
    byTag(mounted.root, "tr").find((element) =>
      element.textContent.includes(name)
    ) as FakeElement;
  const menu = (name: string) =>
    buttons(row(name), OPEN_MENU)[0] as FakeElement;
  const askPhone = async () => {
    await click(OPEN_MENU);
    await click("Telefone");
    await click("Revelar o telefone deste cliente");
  };
  const shown = () => visibleText(mounted.root);
  return { ...mounted, askPhone, click, menu, row, shown };
}

describe("an answer that is not a value", () => {
  it("says nothing about a reveal that fails after the page left", async () => {
    const held = pending();
    const page = await open([held.answer]);
    await page.askPhone();
    page.document.defaultView.dispatch("pagehide");
    held.release(json({ error: "unavailable" }, 503));
    await flush();

    expect(page.shown()).not.toContain(REVEAL_UNKNOWN);
    expect(alertOf(page.root)).toBeUndefined();
  });

  it("says a conflict as a conflict", async () => {
    const page = await open([json({ error: "conflict" }, 409)]);
    await page.askPhone();

    expect(alertOf(page.root)?.textContent).toBe(PROBLEM_TEXT.conflict);
  });
});

describe("the menu of a row", () => {
  it("tells assistive technology whether it is open", async () => {
    const page = await open([]);
    expect(page.menu("M*** S***").getAttribute("aria-expanded")).toBe("false");
    await page.click(OPEN_MENU);

    expect(page.menu("M*** S***").getAttribute("aria-expanded")).toBe("true");
  });

  it("opens on another row at the first click, closing the one that was open", async () => {
    const page = await open([]);
    await page.click(OPEN_MENU, 0);
    page.menu("S*** L***").click();
    await flush();

    expect(buttons(page.row("M*** S***"), "Telefone")).toHaveLength(0);
    expect(buttons(page.row("S*** L***"), "Telefone")).toHaveLength(1);
  });

  it("opens the review without what was said while the menu was open", async () => {
    const secondPage = json({
      customers: [customer("A*** B***", C3)],
      next: null,
    });
    const page = await open([secondPage], C2);
    await page.click(OPEN_MENU);
    await page.click("Carregar mais");
    expect(page.shown()).toContain("Mais clientes lidos.");
    await page.click("Telefone");

    expect(page.shown()).toContain("Revise antes de revelar o telefone");
    expect(page.shown()).not.toContain("Mais clientes lidos.");
  });
});
