import { describe, expect, it } from "vitest";
import { createApi } from "./api";
import { createDom } from "./dom";
import { entitlementText } from "./format";
import {
  allElements,
  buttons,
  byTag,
  FakeDocument,
  type FakeElement,
  visibleText,
} from "./test-dom";
import { diagnostics, flush, json } from "./test-page";
import { diagnosticsView } from "./views/diagnostics";

/**
 * Loja at its edges: each date in its own place, where the focus is when the report arrives by itself, and nothing
 * of the store before left on screen while the next one is read.
 */

const FIRST = { id: "org-a", name: "Loja A" };
const SECOND = { id: "org-b", name: "Loja B" };
const DOWN = () => json({ error: "unavailable" }, 503);

type Reply = () => Response | Promise<Response>;

function held() {
  let release: (answer: Response) => void = () => undefined;
  const promise = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return {
    release: (answer: Response) => release(answer),
    reply: () => promise,
  };
}

function setup(...replies: Reply[]) {
  const document = new FakeDocument();
  const root = document.createElement("div");
  document.body.append(root);
  const api = createApi(async () => {
    const reply = replies.shift();
    if (reply === undefined) {
      throw new Error("unexpected request");
    }
    return await reply();
  });
  const view = diagnosticsView(
    createDom(document as unknown as Document),
    api,
    () => new Date("2026-10-28T15:07:00.000Z")
  );
  root.append(view.element as unknown as FakeElement);
  return { document, root, view };
}

async function shown(report: ReturnType<typeof diagnostics>) {
  const page = setup(() => json(report));
  await page.view.show(FIRST);
  await flush();
  return page;
}

const factOf = (root: FakeElement, label: string) =>
  allElements(root).find(
    (element) =>
      element.tagName === "div" &&
      element.children[0]?.textContent === label &&
      element.children[0]?.tagName === "dt"
  )?.children[1]?.textContent;

const rereadButton = (root: FakeElement) =>
  buttons(root, "Reler a loja")[0] as FakeElement;

const statusText = (root: FakeElement) =>
  allElements(root).find((element) => element.getAttribute("role") === "status")
    ?.textContent;

describe("the report of a store at its edges", () => {
  it("says the day the Pro trial started, not the day of the last billing fact", async () => {
    const { root } = await shown(
      diagnostics({
        billing: {
          lastFactAt: "2026-10-15T15:00:00.000Z",
          trialStartedAt: "2026-09-05T15:00:00.000Z",
        },
      })
    );

    expect(factOf(root, "Teste do Pro começou em")).toBe("05/09/2026");
    expect(factOf(root, "Último fato de cobrança")).toBe("15/10/2026");
  });

  it("says when a temporary grant starts and when it ends", async () => {
    const { root } = await shown(
      diagnostics({
        grants: [
          {
            expiresAt: "2026-11-20T15:00:00.000Z",
            flagValue: null,
            key: "variants.active.max",
            limitValue: 2000,
            revokedAt: null,
            startsAt: "2026-10-05T15:00:00.000Z",
          } as ReturnType<typeof diagnostics>["grants"][number],
        ],
      })
    );

    const grants = byTag(root, "table")[1] as FakeElement;
    const cells = byTag(grants, "td").map((cell) => cell.textContent);
    expect(cells.slice(2, 4)).toEqual(["05/10/2026", "20/11/2026"]);
  });

  it("separates the features raised by a grant", async () => {
    const { root } = await shown(
      diagnostics({
        entitlements: {
          raisedByGrant: ["offline.write", "public_catalog"],
        },
        grants: [
          {
            expiresAt: "2026-11-20T15:00:00.000Z",
            flagValue: true,
            key: "offline.write",
            limitValue: null,
            revokedAt: null,
            startsAt: "2026-10-05T15:00:00.000Z",
          } as ReturnType<typeof diagnostics>["grants"][number],
        ],
      })
    );

    expect(visibleText(root)).toContain(
      `agora: ${entitlementText("offline.write")}, ${entitlementText("public_catalog")}.`
    );
  });

  it("does not pull the focus back to the title when the first read answers", async () => {
    const first = held();
    const { document, view } = setup(first.reply);
    const shownStore = view.show(FIRST);
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    elsewhere.focus();

    first.release(json(diagnostics({ id: "org-a", name: "Loja A" })));
    await shownStore;

    expect(document.activeElement?.tagName).toBe("input");
  });

  it("keeps nothing of the store before while the next one is read", async () => {
    const second = held();
    const { root, view } = setup(
      () => json(diagnostics({ id: "org-a", name: "Loja A" })),
      second.reply
    );
    await view.show(FIRST);
    expect(visibleText(root)).toContain("Uso e limites");

    view.show(SECOND);
    await flush();

    expect(visibleText(root)).toContain("Loja B");
    expect(visibleText(root)).not.toContain("Loja A");
    expect(visibleText(root)).not.toContain("Uso e limites");
  });

  it("takes away the Reler a loja of the store that failed while the next one is read", async () => {
    const second = held();
    const { root, view } = setup(DOWN, second.reply);
    await view.show(FIRST);
    expect(rereadButton(root).hasAttribute("hidden")).toBe(false);

    view.show(SECOND);
    await flush();

    expect(rereadButton(root).hasAttribute("hidden")).toBe(true);
  });

  it("says it is loading when the operator asks to read again", async () => {
    const again = held();
    const { root, view } = setup(DOWN, again.reply);
    await view.show(FIRST);

    rereadButton(root).click();
    await flush();

    expect(statusText(root)).toBe("Carregando a loja…");
  });
});
