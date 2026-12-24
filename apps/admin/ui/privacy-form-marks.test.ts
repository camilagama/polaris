import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byId,
  type FakeElement,
  visibleText,
} from "./test-dom";
import {
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { PrivacyCaseDetail } from "./types";
import { MAX_REFERENCE_LENGTH, NO_PERSONAL_DATA } from "./views/privacy-form";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const REVIEW = "Revise antes de registrar";
const REASON = "aviso-encerramento-motivo";

const PRIVACY = {
  ...OWNER,
  capabilities: [
    ...OWNER.capabilities,
    "privacy_case:manage",
    "organization:purge",
  ],
};

function detail(stage: string): PrivacyCaseDetail {
  return {
    actions: [],
    audit: [],
    case: {
      closedAt: null,
      id: CASE,
      openedAt: "2026-10-30T15:00:00.000Z",
      organizationId: STORE,
      organizationName: "Loja da Ana",
      resolution: null,
      status: "open",
    },
    privacy: {
      channel: "email",
      decision: stage === "decided" ? "accept" : null,
      decisionNote: null,
      decisionReason: null,
      dueAt: "2026-11-14T15:00:00.000Z",
      identityMethod: "email_ownership",
      identityStatus: "verified",
      note: null,
      overdue: false,
      polarisRole: "controller",
      receivedAt: "2026-10-30T15:00:00.000Z",
      requesterKind: "organization_owner",
      requestType: "deletion",
      resolvedAt: null,
      scopeCategories: ["customers"],
      stage,
      subjectReference: null,
    },
  } as PrivacyCaseDetail;
}

const open = (stage: string, status = "active") =>
  mount(
    [
      json(detail(stage)),
      json(diagnostics({ id: STORE, name: "Loja da Ana", status })),
    ],
    json(PRIVACY),
    () => NOW,
    screenContext({ id: CASE, screen: "privacidade-caso" })
  );

const click = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.focus();
  target.click();
  await flush();
};

/** A browser fires both events when the operator picks an option or types. */
const fill = (field: FakeElement, value: string) => {
  field.value = value;
  field.dispatch("input");
  field.dispatch("change");
};

describe("a refused choice of a list", () => {
  it("is no longer marked once the operator chooses", async () => {
    const { root } = await open("identity_checked");
    await click(root, "Revisar papel do Polaris");
    const role = byId(root, "etapa-role-papel");
    expect(role.getAttribute("aria-invalid")).toBe("true");

    fill(role, "controller");

    expect(role.getAttribute("aria-invalid")).toBeNull();
    expect(byId(root, "etapa-role-papel-erro").textContent).toBe("");
  });
});

describe("a refused group of radios", () => {
  const openDismissal = async () => {
    const mounted = await open("decided", "closed");
    await click(mounted.root, "Dispensar o aviso");
    const group = byId(mounted.root, REASON);
    const radios = allElements(group).filter(
      (element) => element.getAttribute("type") === "radio"
    );
    return { ...mounted, group, radios };
  };

  it("marks every radio, focuses the first and ties the group to the message", async () => {
    const { document, group, radios, root } = await openDismissal();

    await click(root, "Revisar a dispensa");

    const message = byId(root, `${REASON}-erro`);
    expect(message.textContent).toBe("Escolha o motivo da dispensa.");
    expect(group.getAttribute("aria-describedby")).toBe(`${REASON}-erro`);
    expect(radios.map((radio) => radio.getAttribute("aria-invalid"))).toEqual(
      radios.map(() => "true")
    );
    expect(document.activeElement?.getAttribute("id")).toBe(
      radios[0]?.getAttribute("id")
    );
  });

  it("is cleared, all of it, once one radio is checked", async () => {
    const { radios, root } = await openDismissal();
    await click(root, "Revisar a dispensa");
    const [, second] = radios;
    if (second === undefined) {
      throw new Error("no second reason");
    }

    second.checked = true;
    second.dispatch("change");

    expect(byId(root, `${REASON}-erro`).textContent).toBe("");
    expect(radios.map((radio) => radio.getAttribute("aria-invalid"))).toEqual(
      radios.map(() => null)
    );
  });
});

describe("the text fields of the steps", () => {
  it("take no autofill from the browser", async () => {
    const decision = await open("scoped");
    const action = await open("decided");

    expect(
      byId(decision.root, "etapa-decision-nota").getAttribute("autocomplete")
    ).toBe("off");
    expect(
      byId(action.root, "etapa-actions-registro").getAttribute("autocomplete")
    ).toBe("off");
  });

  it("read the warning about personal data with the note", async () => {
    const { root } = await open("scoped");

    const described =
      byId(root, "etapa-decision-nota")
        .getAttribute("aria-describedby")
        ?.split(" ") ?? [];

    expect(described).toContain("etapa-decision-nota-dica");
    expect(byId(root, "etapa-decision-nota-dica").textContent).toBe(
      NO_PERSONAL_DATA
    );
  });
});

describe("the reference to the subject", () => {
  const review = async (reference: string) => {
    const { root } = await open("role_determined");
    const box = byId(root, "etapa-scope-customers");
    box.checked = true;
    box.dispatch("change");
    fill(byId(root, "etapa-scope-referencia"), reference);
    await click(root, "Revisar escopo");
    return root;
  };

  it("may be left empty", async () => {
    const root = await review("");

    expect(visibleText(root)).toContain(REVIEW);
  });

  it(`is taken up to ${MAX_REFERENCE_LENGTH} characters`, async () => {
    const root = await review("a".repeat(MAX_REFERENCE_LENGTH));

    expect(visibleText(root)).toContain(REVIEW);
  });

  it("is refused on the field past that limit, before the review", async () => {
    const root = await review("a".repeat(MAX_REFERENCE_LENGTH + 1));

    expect(visibleText(root)).not.toContain(REVIEW);
    expect(
      byId(root, "etapa-scope-referencia").getAttribute("aria-invalid")
    ).toBe("true");
  });
});
