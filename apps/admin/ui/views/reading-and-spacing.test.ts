import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { allElements, byTag, FakeElement, visibleText } from "../test-dom";
import { json, mount, OWNER, screenContext } from "../test-page";
import type {
  OperationalIncidentSummary,
  PrivacyCaseDetail,
  SupportCaseDetail,
} from "../types";

/**
 * What the sheet needs from the markup to keep the Admin's words whole: the places where a technical name may break,
 * the class of the sentence that says a case is closed and the class of the link that stays in one piece.
 */

const ID = "0199a0a0-0000-7000-8000-00000000f00d";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";

const sheet = readFileSync(new URL("../admin.css", import.meta.url), "utf8");
const SUBJECT_FROM_A_WIDE_CARD =
  /@container \(min-width: 48rem\) \{\s*\.grid\.incidents code\.subject \{\s*overflow-wrap: break-word;\s*\}\s*\}/;
const SUBJECT_IN_A_TIGHT_TABLE =
  /@container \(width > 40rem\) and \(width < 48rem\) \{\s*\.grid\.incidents code\.subject \{\s*line-break: anywhere;\s*\}\s*\}/;

const incident = (subject: string): OperationalIncidentSummary => ({
  cause: "retries_exhausted",
  deadEvents: 2,
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  id: ID,
  kind: "queue_dead_letter",
  lastReference: null,
  lastSeenAt: "2026-10-28T13:05:00.000Z",
  occurrenceCount: 7,
  subject,
});

const list = (subject: string) =>
  mount(
    [json({ incidents: [incident(subject)], next: null })],
    json({
      ...OWNER,
      capabilities: ["operational_incident:read", "platform:read"],
    }),
    undefined,
    screenContext({ screen: "incidentes" })
  );

const supportCase: SupportCaseDetail = {
  audit: [],
  case: {
    closedAt: "2026-10-28T15:05:00.000Z",
    context: null,
    id: ID,
    kind: "support",
    openedAt: "2026-10-28T13:05:00.000Z",
    openedBy: OWNER.principal.id,
    organizationId: STORE,
    organizationName: "Loja da Ana",
    reason: "Dono pediu ajuda",
    resolution: "Aviso religado.",
    status: "closed",
  },
  grants: [],
};

const privacyCase: PrivacyCaseDetail = {
  actions: [],
  audit: [],
  case: {
    closedAt: null,
    id: ID,
    openedAt: "2026-10-28T13:05:00.000Z",
    organizationId: STORE,
    organizationName: "Loja da Ana",
    resolution: null,
    status: "open",
  },
  privacy: {
    channel: "email",
    decision: null,
    decisionNote: null,
    decisionReason: null,
    dueAt: "2026-11-19T02:59:59.000Z",
    identityMethod: "email_ownership",
    identityStatus: "verified",
    note: null,
    overdue: false,
    polarisRole: null,
    receivedAt: "2026-10-28T13:00:00.000Z",
    requesterKind: "organization_owner",
    requestType: "deletion",
    resolvedAt: null,
    scopeCategories: null,
    stage: "identity_checked",
    subjectReference: null,
  },
};

/** The text of an element as the pieces between the places where it may break. */
function pieces(element: FakeElement): string[] {
  const found = [""];
  for (const node of element.childNodes) {
    if (node instanceof FakeElement) {
      expect(node.tagName).toBe("wbr");
      found.push("");
    } else {
      found[found.length - 1] += node.textContent;
    }
  }
  return found;
}

const classesOf = (element: FakeElement | undefined) =>
  (element?.getAttribute("class") ?? "").split(" ");

const storeLink = (root: FakeElement) =>
  byTag(root, "a").find((link) => link.textContent === "Ver loja");

describe("the subject in the list of falhas de envio", () => {
  it.each([
    ["billing.payment_confirmed", ["billing.", "payment_", "confirmed"]],
    ["email.closure_notice", ["email.", "closure_", "notice"]],
    ["unknown", ["unknown"]],
  ])(
    "%s reads whole, with a place to break after each dot or underscore",
    async (subject, expected) => {
      const { root } = await list(subject);
      const code = byTag(root, "code")[0] as FakeElement;

      expect(pieces(code)).toEqual(expected);
      expect(code.textContent).toBe(subject);
      expect(visibleText(root)).toContain(subject);
      expect(classesOf(code)).toContain("subject");
    }
  );

  it("asks for whole words only from a card of 48 rem", () => {
    expect(sheet).toMatch(SUBJECT_FROM_A_WIDE_CARD);
    expect(sheet).toMatch(SUBJECT_IN_A_TIGHT_TABLE);
    expect(sheet.split(".grid.incidents code.subject")).toHaveLength(3);
  });

  it("keeps the cut at 80 characters", async () => {
    const { root } = await list(`billing.${"a".repeat(100)}`);

    expect(byTag(root, "code")[0]?.textContent).toBe(
      `billing.${"a".repeat(72)}…`
    );
  });
});

describe("the sentence of a closed case", () => {
  const open = () =>
    mount(
      [json(supportCase)],
      undefined,
      undefined,
      screenContext({ id: ID, screen: "caso" })
    );

  it("is written as a support sentence", async () => {
    const { root } = await open();

    const sentence = allElements(root).find(
      (element) =>
        element.tagName === "p" &&
        element.textContent.startsWith("Atendimento fechado em")
    );
    expect(classesOf(sentence)).toContain("hint");
    expect(classesOf(sentence)).toContain("closing-line");
  });

  it("leaves Ver loja in one piece", async () => {
    const { root } = await open();

    expect(classesOf(storeLink(root))).toContain("store-link");
  });
});

describe("Ver loja in a data request", () => {
  it("stays in one piece", async () => {
    const { root } = await mount(
      [json(privacyCase)],
      json({
        ...OWNER,
        capabilities: [
          "organization:diagnose",
          "platform:read",
          "privacy_case:manage",
        ],
      }),
      undefined,
      screenContext({ id: ID, screen: "privacidade-caso" })
    );

    expect(classesOf(storeLink(root))).toContain("store-link");
  });
});
