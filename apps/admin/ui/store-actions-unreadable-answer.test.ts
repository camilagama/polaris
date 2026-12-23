import { describe, expect, it } from "vitest";
import { buttons, type FakeElement, visibleText } from "./test-dom";
import {
  type Answer,
  diagnostics,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import type { SupportCaseDetail } from "./types";

/**
 * The store's actions when an answer cannot be read or comes out of order, and how the two marks look while the
 * page does not know which one holds.
 */

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const MARK = "Marcar como loja interna do Polaris";
const UNMARK = "Desmarcar loja interna";
const REREAD = "Reler a situação";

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
    reason: "Dono pediu ajuda com o estoque",
    resolution: null,
    status: "open",
  },
  grants: [],
});

const state = (status: string) => json(diagnostics({ id: STORE, status }));

const unavailable = () => json({ error: "unavailable" }, 503);

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

async function open(answers: Answer[]) {
  const mounted = await mount(
    [json(detail()), ...answers],
    json({
      ...OWNER,
      capabilities: [
        ...OWNER.capabilities,
        "organization:suspend",
        "organization:classify",
      ],
    }),
    () => new Date("2026-10-28T15:07:00.000Z"),
    screenContext({ id: CASE, screen: "caso" })
  );
  const button = (text: string): FakeElement => {
    const [target] = buttons(mounted.root, text);
    if (target === undefined) {
      throw new Error(`no button ${text}`);
    }
    return target;
  };
  const click = async (text: string) => {
    button(text).click();
    await flush();
  };
  const shown = () => visibleText(mounted.root);
  return { ...mounted, button, click, shown };
}

describe("an answer the page cannot read", () => {
  it("does not take a suspension whose change is not yes or no as done", async () => {
    const page = await open([
      state("active"),
      json({ changed: "false", status: "suspended" }),
    ]);
    await page.click("Suspender a loja");
    await page.click("Confirmar suspensão da loja");

    expect(page.shown()).toContain("Não deu para confirmar");
    expect(page.shown()).not.toContain("Loja suspensa às");
  });

  it("does not take a mark that is not yes or no as written", async () => {
    const page = await open([
      state("active"),
      json({ changed: true, internal: "false" }),
    ]);
    await page.click(MARK);

    expect(page.shown()).toContain("Não deu para confirmar");
    expect(page.shown()).not.toContain("está marcada como interna");
  });
});

describe("two reads of the store's situation", () => {
  it("keeps the newer one when the older answers after it", async () => {
    const older = pending();
    const page = await open([unavailable(), older.answer, state("suspended")]);
    await page.click(REREAD);
    await page.click(REREAD);
    older.release(state("active"));
    await flush();

    expect(page.shown()).toContain("Situação da loja: Suspensa.");
    expect(buttons(page.root, "Suspender a loja")).toHaveLength(0);
  });
});

describe("the two marks", () => {
  it("lowers the unmark while the mark is unknown, and not once the store is known to be internal", async () => {
    const page = await open([
      state("active"),
      json({ changed: true, internal: true }),
    ]);
    expect(page.button(MARK).getAttribute("class")).toBe("secondary");
    expect(page.button(UNMARK).getAttribute("class")).toBe("ghost");
    await page.click(MARK);

    expect(page.button(UNMARK).getAttribute("class")).toBe("secondary");
  });
});
