import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  type Answer,
  accessRedirect,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";
import { NO_ACCESS } from "./views/access";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199d0d0-0000-7000-8000-0000000000a1";
const NOW = "2026-10-28T15:07:00.000Z";
const ENDS = "2026-10-28T18:45:00.000Z";
const AFTER_END = "2026-10-28T18:46:00.000Z";
const CUSTOMER = "Carlos Cliente";

const OPERATOR = {
  ...OWNER,
  capabilities: [
    "support_case:manage",
    "tenant_access:grant",
    "tenant_data:read",
  ],
};

function detail(grants: { active: boolean }[] = []): SupportCaseDetail {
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
      reason: "Dono não acha um cliente",
      resolution: null,
      status: "open",
    },
    grants: grants.map(({ active }) => ({
      active,
      expiresAt: ENDS,
      id: GRANT,
      principalId: OWNER.principal.id,
      revokedAt: null,
      startsAt: NOW,
    })),
  };
}

const page = () =>
  json({
    customers: [
      {
        archived: false,
        email: "c***@e***.br",
        hasNotes: false,
        id: "0199e0e0-0000-7000-8000-0000000000b1",
        name: CUSTOMER,
        phone: "***",
      },
    ],
    next: null,
  });

const open = async (first: SupportCaseDetail, answers: Answer[]) => {
  const clock = { now: new Date(NOW) };
  const mounted = await mount(
    [json(first), ...answers],
    json(OPERATOR),
    () => clock.now,
    screenContext({ id: CASE, screen: "caso" })
  );
  return { ...mounted, clock };
};

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.click();
  await flush();
};

const sectionOf = (root: FakeElement) => {
  const found = allElements(root).find(
    (element) => element.getAttribute("aria-labelledby") === "acesso-titulo"
  );
  if (found === undefined) {
    throw new Error("no access section");
  }
  return found;
};

describe("an access the page learns late that it ended", () => {
  it("is said over when the server gives it and, on the reread, no longer counts it", async () => {
    // the server's clock decides; this device's is still before the end
    const { root } = await open(detail(), [
      json(
        {
          caseId: CASE,
          expiresAt: ENDS,
          id: GRANT,
          organizationId: STORE,
          startsAt: NOW,
        },
        201
      ),
      json(detail([{ active: false }])),
    ]);
    await click(root, "Dar acesso aos clientes");
    byId(root, "acesso-minutos").value = "60";
    await click(root, "Revisar o acesso");

    await click(root, "Confirmar acesso");
    await flush();

    expect(visibleText(root)).toContain("Acesso dado. O acesso acabou.");
    expect(visibleText(root)).not.toContain("Use Ver clientes");
  });

  it("shows no customer of a late page once a key press found the access had run out", async () => {
    let release: (response: Response) => void = () => undefined;
    const late: Answer = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    const { clock, root } = await open(detail([{ active: true }]), [late]);
    await click(root, "Ver clientes");

    clock.now = new Date(AFTER_END);
    sectionOf(root).dispatch("keydown");
    release(page());
    await flush();

    expect(visibleText(root)).toContain(NO_ACCESS);
    expect(visibleText(root)).not.toContain(CUSTOMER);
  });

  it("takes the customers off the screen when the Access session ends", async () => {
    const { root } = await open(detail([{ active: true }]), [
      page(),
      () => Promise.resolve(accessRedirect()),
    ]);
    await click(root, "Ver clientes");
    expect(visibleText(root)).toContain(CUSTOMER);

    await click(root, "Atualizar a lista");

    expect(alertOf(sectionOf(root))?.textContent).toBe(PROBLEM_TEXT.session);
    expect(visibleText(root)).not.toContain(CUSTOMER);
  });
});
