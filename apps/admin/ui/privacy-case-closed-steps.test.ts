import { describe, expect, it } from "vitest";
import {
  allElements,
  buttons,
  byId,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import { flush, json, mount, OWNER, screenContext } from "./test-page";
import type { PrivacyCaseDetail } from "./types";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOW = new Date("2026-11-05T15:00:00.000Z");
const CLOSED_WITHOUT_STEPS = "fechado sem passar pelas etapas";
const NO_CATEGORY = "Marque ao menos uma categoria.";

const PRIVACY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

function detail(
  stage: string,
  status: "closed" | "open",
  decision: string | null = "accept"
): PrivacyCaseDetail {
  return {
    actions: [],
    audit: [],
    case: {
      closedAt: status === "closed" ? "2026-11-02T15:00:00.000Z" : null,
      id: CASE,
      openedAt: "2026-10-30T15:00:00.000Z",
      organizationId: STORE,
      organizationName: "Loja da Ana",
      resolution: null,
      status,
    },
    privacy: {
      channel: "email",
      decision,
      decisionNote: null,
      decisionReason: null,
      dueAt: "2026-11-14T15:00:00.000Z",
      identityMethod: "email_ownership",
      identityStatus: "verified",
      note: null,
      overdue: false,
      polarisRole: "controller",
      receivedAt: "2026-10-30T15:00:00.000Z",
      requesterKind: "data_subject",
      requestType: "deletion",
      resolvedAt: stage === "resolved" ? "2026-11-02T15:00:00.000Z" : null,
      scopeCategories: ["customers"],
      stage,
      subjectReference: null,
    },
  } as PrivacyCaseDetail;
}

const open = (of: PrivacyCaseDetail) =>
  mount(
    [json(of)],
    json(PRIVACY),
    () => NOW,
    screenContext({ id: CASE, screen: "privacidade-caso" })
  );

const stepLine = (root: FakeElement, name: string) =>
  byTag(root, "li").find((item) => item.textContent.startsWith(name))
    ?.textContent;

const currentSteps = (root: FakeElement) =>
  allElements(root).filter(
    (element) => element.getAttribute("aria-current") === "step"
  );

const submit = async (root: FakeElement, text: string) => {
  const [target] = buttons(root, text);
  if (target === undefined) {
    throw new Error(`no button ${text}`);
  }
  target.focus();
  target.click();
  await flush();
};

describe("a privacy case that was resolved", () => {
  it("says no action was recorded for a refusal resolved without one", async () => {
    const { root } = await open(detail("resolved", "closed", "reject"));

    expect(stepLine(root, "5. Ações")).toBe(
      "5. Ações · sem ação: uma recusa não tem o que registrar."
    );
  });

  it("does not call a referral resolved without action a refusal", async () => {
    const { root } = await open(
      detail("resolved", "closed", "redirect_to_controller")
    );

    expect(stepLine(root, "5. Ações")).toBe("5. Ações · sem ação registrada.");
  });

  it("does not warn that it was closed without going through the steps", async () => {
    const { root } = await open(detail("resolved", "closed"));

    expect(stepLine(root, "6. Resolução")).toContain("feita");
    expect(visibleText(root)).not.toContain(CLOSED_WITHOUT_STEPS);
  });
});

describe("a privacy case closed before the last step", () => {
  it.each([
    ["decided", "Revisar ações"],
    ["executed", "Revisar resolução"],
  ])("opens no step when it stopped at %s", async (stage, button) => {
    const { root } = await open(detail(stage, "closed"));

    expect(visibleText(root)).toContain(CLOSED_WITHOUT_STEPS);
    expect(currentSteps(root)).toHaveLength(0);
    expect(buttons(root, button)).toHaveLength(0);
  });
});

describe("the fields of the open step", () => {
  it("marks only the first question of the identity when nothing was chosen", async () => {
    const { document, root } = await open(detail("requested", "open", null));

    await submit(root, "Revisar identidade");

    const status = byId(root, "etapa-identity-status");
    expect(status.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement?.getAttribute("id")).toBe(
      "etapa-identity-status"
    );
    expect(
      byId(root, "etapa-identity-metodo").getAttribute("aria-invalid")
    ).toBeNull();
    expect(byId(root, "etapa-identity-metodo-erro").textContent).toBe("");
  });

  it("puts the focus on the first category and takes the message away once one is checked", async () => {
    const { document, root } = await open(
      detail("role_determined", "open", null)
    );

    await submit(root, "Revisar escopo");

    const first = byId(root, "etapa-scope-account");
    expect(document.activeElement?.getAttribute("id")).toBe(
      "etapa-scope-account"
    );
    const message = byId(root, "etapa-scope-categorias-erro");
    expect(message.textContent).toBe(NO_CATEGORY);
    first.checked = true;
    first.dispatch("change");
    expect(message.textContent).toBe("");
  });

  it("stops the code of the record at the size of a UUID", async () => {
    const { root } = await open(detail("decided", "open"));

    expect(byId(root, "etapa-actions-registro").getAttribute("maxlength")).toBe(
      "36"
    );
  });
});
