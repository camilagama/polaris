import { describe, expect, it } from "vitest";
import { brasiliaDay } from "./format";
import { allElements, byTag, type FakeElement } from "./test-dom";
import { json, mount, OWNER, screenContext } from "./test-page";

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const PLACED = "2026-10-01T15:00:00.000Z";
const REVIEW = "2026-12-15T15:00:00.000Z";
const COUNT = "1 trava legal.";

const MAY = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "organization:legal_hold"],
};

const open = () =>
  mount(
    [
      json({
        dueForReview: 0,
        holds: [
          {
            id: "hold-a1",
            organizationId: STORE,
            placedAt: PLACED,
            placedBy: OWNER.principal.id,
            reviewAt: REVIEW,
            reviewDue: false,
            supportCaseId: "0199a0a0-0000-7000-8000-00000000c0de",
          },
        ],
        next: null,
      }),
    ],
    json(MAY),
    () => new Date("2026-11-05T15:00:00.000Z"),
    screenContext({ screen: "retencoes" })
  );

const withClass = (root: FakeElement, name: string) =>
  allElements(root).filter((element) => element.getAttribute("class") === name);

describe("Lojas com trava legal, when the list opens", () => {
  it("names each date of the hold in the store link", async () => {
    const { root } = await open();

    const [link] = byTag(root, "tbody").flatMap((body) => byTag(body, "a"));

    expect(link?.getAttribute("aria-label")).toContain(
      `desde ${brasiliaDay(PLACED)}, revisão em ${brasiliaDay(REVIEW)},`
    );
  });

  it("warns of no pending review when the server counts none", async () => {
    const { root } = await open();

    const warnings = withClass(root, "warning");
    expect(byTag(root, "tbody")[0]?.children).toHaveLength(1);

    expect(warnings).not.toHaveLength(0);
    expect(warnings.every((warning) => warning.hasAttribute("hidden"))).toBe(
      true
    );
  });

  it("announces the count without taking the focus", async () => {
    const { document, root } = await open();

    const counted = withClass(root, "status").find(
      (element) => element.textContent === COUNT
    );

    expect(counted?.getAttribute("role")).toBe("status");
    expect(document.activeElement === counted).toBe(false);
  });
});
