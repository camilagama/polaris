import { describe, expect, it } from "vitest";
import { byTag, type FakeElement } from "./test-dom";
import { diagnostics, json, mount, screenContext } from "./test-page";

/** The links between the Admin's case screens: the name each one says, where it goes and how it is set on the page. */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const OPEN_A_CASE = "Abrir atendimento de suporte";

const linkNamed = (root: FakeElement, text: string) =>
  byTag(root, "a").find((link) => link.textContent === text);

describe("the link that opens a case", () => {
  it("goes from the list of every store's cases to the new case screen, set as the screen's button", async () => {
    const { root } = await mount(
      [json({ cases: [], next: null })],
      undefined,
      undefined,
      screenContext({ screen: "casos" })
    );

    const link = linkNamed(root, OPEN_A_CASE);

    expect(link?.getAttribute("href")).toBe("/casos/novo");
    expect(link?.getAttribute("class")).toBe("button-link");
    expect(link?.parent?.getAttribute("class")).toBe("action-link");
  });
});

describe("the link to an open case of a store", () => {
  it("is named by when the case was opened, so two of them are told apart", async () => {
    const { root } = await mount(
      [
        json({
          cases: [
            {
              id: CASE,
              kind: "support",
              openedAt: "2026-10-28T13:05:00.000Z",
              organizationId: STORE,
              reason: "Dono pediu ajuda",
              status: "open",
            },
          ],
          next: null,
        }),
        json(diagnostics({ id: STORE })),
      ],
      undefined,
      undefined,
      screenContext({ id: STORE, screen: "loja" })
    );

    expect(linkNamed(root, "Ver atendimento")?.getAttribute("aria-label")).toBe(
      "Ver atendimento aberto em 28/10/2026 10:05"
    );
  });
});
