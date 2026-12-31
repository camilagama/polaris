import { describe, expect, it } from "vitest";
import { byTag, FakeElement } from "../test-dom";
import { json, mount, OWNER, screenContext } from "../test-page";
import type { OperationalIncidentSummary } from "../types";

/**
 * What the list of falhas de envio and the list of data requests write for the sheet to keep them inside their card. The
 * rules themselves are held by `src/ui/tables-stay-in-card.test.ts`, which may read the sheet.
 */

const ID = "0199a0a0-0000-7000-8000-00000000f00d";

const incident = (
  fields: Partial<OperationalIncidentSummary>
): OperationalIncidentSummary => ({
  cause: "retries_exhausted",
  deadEvents: 2,
  firstSeenAt: "2026-10-20T13:05:00.000Z",
  id: ID,
  kind: "queue_dead_letter",
  lastReference: null,
  lastSeenAt: "2026-10-28T13:05:00.000Z",
  occurrenceCount: 7,
  subject: "billing.payment_confirmed",
  ...fields,
});

const incidentList = async (
  fields: Partial<OperationalIncidentSummary> = {}
) => {
  const { root } = await mount(
    [json({ incidents: [incident(fields)], next: null })],
    json({
      ...OWNER,
      capabilities: ["operational_incident:read", "platform:read"],
    }),
    undefined,
    screenContext({ screen: "incidentes" })
  );
  return root;
};

const classesOf = (element: FakeElement | undefined) =>
  (element?.getAttribute("class") ?? "").split(" ");

/** The text of an element as the pieces between the places where it may break. */
function pieces(element: FakeElement | undefined): string[] {
  const found = [""];
  for (const node of element?.childNodes ?? []) {
    if (node instanceof FakeElement) {
      found.push("");
    } else {
      found[found.length - 1] += node.textContent;
    }
  }
  return found;
}

const cell = (root: FakeElement, label: string) =>
  byTag(root, "td").find((td) => td.getAttribute("data-label") === label);

describe("the list of falhas de envio", () => {
  it("is marked as the list the rules are for", async () => {
    const root = await incidentList();

    expect(classesOf(byTag(root, "table")[0])).toContain("incident-list");
  });

  it.each([
    [
      "Tipo",
      { kind: "billing_reference_missing" },
      ["tipo desconhecido: billing_", "reference_", "missing"],
    ],
    [
      "Causa",
      { cause: "refund_rearm_refused" },
      ["causa desconhecida: refund_", "rearm_", "refused"],
    ],
  ])(
    "lets an unknown code of %s break after its underscores, as one value of the cell",
    async (label, fields, expected) => {
      const root = await incidentList(fields);
      const found = cell(root, label);

      expect(found?.childNodes).toHaveLength(1);
      const value = found?.childNodes[0] as FakeElement;
      expect(pieces(value)).toEqual(expected);
      expect(value.textContent).toBe(expected.join(""));
    }
  );

  it.each([
    [
      `a.${"m".repeat(30)}`,
      ["a.", "m".repeat(14), "m".repeat(14), "m".repeat(2)],
    ],
    [`a.${"m".repeat(14)}`, ["a.", "m".repeat(14)]],
    [
      "billing.operator_renewal_cancel_requested",
      ["billing.", "operator_", "renewal_", "cancel_", "requested"],
    ],
    ["organization.closure_notice", ["organization.", "closure_", "notice"]],
  ])(
    "breaks a run of the subject %s only when it is longer than 14",
    async (subject, expected) => {
      const root = await incidentList({ subject });
      const [code] = byTag(root, "code");

      expect(pieces(code)).toEqual(expected);
      expect(code?.textContent).toBe(subject);
    }
  );
});

describe("the list of data requests", () => {
  it("is marked as the list the rule is for", async () => {
    const { root } = await mount(
      [json({ cases: [], next: null })],
      json({
        ...OWNER,
        capabilities: ["platform:read", "privacy_case:manage"],
      }),
      undefined,
      screenContext({ screen: "privacidade" })
    );

    expect(classesOf(byTag(root, "table")[0])).toContain("privacy-list");
  });
});
