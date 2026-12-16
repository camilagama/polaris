import { describe, expect, it } from "vitest";
import { createApi, PROBLEM_TEXT } from "./api";
import { createDom } from "./dom";
import {
  allElements,
  buttons,
  FakeDocument,
  type FakeElement,
} from "./test-dom";
import { alertOf, diagnostics, flush, json } from "./test-page";
import { diagnosticsView } from "./views/diagnostics";

/**
 * "Reler a loja": when the read of a store fails, the operator can read it again without reloading the page. The
 * button waits for the answer without leaving, never shows for a failure that reading again does not fix, and a
 * read the operator asked for moves the focus (to the title when it works, to the notice when it fails again).
 */

const STORE = { id: "org-a", name: "Loja A" };
const DOWN = () => json({ error: "unavailable" }, 503);
const OFFLINE = new TypeError("offline");

type Reply = Response | Error | (() => Promise<Response>);

function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

function setup(...replies: Reply[]) {
  const document = new FakeDocument();
  const root = document.createElement("div");
  document.body.append(root);
  const queue = [...replies];
  const paths: string[] = [];
  const read: string[] = [];
  const api = createApi((path) => {
    paths.push(path);
    const reply = queue.shift();
    if (reply === undefined) {
      throw new Error(`unexpected request to ${path}`);
    }
    if (reply instanceof Error) {
      return Promise.reject(reply);
    }
    return typeof reply === "function" ? reply() : Promise.resolve(reply);
  });
  const view = diagnosticsView(
    createDom(document as unknown as Document),
    api,
    () => new Date("2026-10-28T15:07:00.000Z"),
    (organization) => {
      read.push(organization.id);
    }
  );
  root.append(view.element as unknown as FakeElement);
  const reread = () =>
    buttons(root, "Reler a loja").find(
      (button) => !button.hasAttribute("hidden")
    );
  const title = () =>
    allElements(root).find(
      (element) => element.getAttribute("id") === "loja-titulo"
    );
  return { document, paths, read, reread, root, title, view };
}

async function opened(...replies: Reply[]) {
  const page = setup(...replies);
  await page.view.show(STORE);
  await flush();
  return page;
}

describe("Reler a loja", () => {
  it("shows after the notice when the read fails without network, and reads once more by the button", async () => {
    const { document, paths, read, reread, root, title } = await opened(
      OFFLINE,
      json(diagnostics({ id: "org-a", name: "Loja A" }))
    );
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.network);
    expect(read).toEqual([]);
    expect(reread()?.getAttribute("class")).toBe("secondary");
    reread()?.click();
    await flush();
    expect(paths).toHaveLength(2);
    expect(paths[1]).toBe("/api/organizations/org-a/diagnostics");
    expect(read).toEqual(["org-a"]);
    expect(reread()).toBeUndefined();
    expect(alertOf(root)).toBeUndefined();
    expect(document.activeElement).toBe(title());
  });

  it("stays, with the focus on the notice, when the second read fails too", async () => {
    const { document, reread, root } = await opened(DOWN(), DOWN());
    reread()?.click();
    await flush();
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alertOf(root));
    expect(reread()).toBeDefined();
    expect(reread()?.getAttribute("aria-disabled")).toBe("false");
  });

  it("stays on the page while reading and a second tap reads nothing", async () => {
    const second = held();
    const { paths, read, reread } = await opened(DOWN(), second.answer);
    const button = reread();
    button?.click();
    await flush();
    expect(button?.getAttribute("aria-disabled")).toBe("true");
    expect(reread()).toBe(button);
    button?.click();
    button?.click();
    await flush();
    expect(paths).toHaveLength(2);
    second.release(json(diagnostics({ id: "org-a", name: "Loja A" })));
    await flush();
    expect(paths).toHaveLength(2);
    expect(read).toEqual(["org-a"]);
  });

  it.each([
    ["not_found", json({ error: "not_found" }, 404), PROBLEM_TEXT.not_found],
    ["forbidden", json({ error: "forbidden" }, 403), PROBLEM_TEXT.forbidden],
    [
      "session",
      { ok: false, status: 0, type: "opaqueredirect" } as Response,
      PROBLEM_TEXT.session,
    ],
  ])("does not show for %s", async (_name, answer, text) => {
    const { reread, root } = await opened(answer);
    expect(alertOf(root)?.textContent).toBe(text);
    expect(reread()).toBeUndefined();
  });

  it("takes the button away when the read it asked for ends in a failure it does not fix", async () => {
    const { reread, root } = await opened(
      DOWN(),
      json({ error: "not_found" }, 404)
    );
    reread()?.click();
    await flush();
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.not_found);
    expect(reread()).toBeUndefined();
  });

  it("keeps the focus on the field when the automatic read fails", async () => {
    const read = held();
    const { document, reread, root, view } = setup(read.answer);
    const field = document.createElement("input");
    root.append(field);
    const shown = view.show(STORE);
    await flush();
    field.focus();
    read.release(DOWN());
    await shown;
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(reread()).toBeDefined();
    expect(document.activeElement).toBe(field);
  });

  it("neither shows nor hides the button for the late answer of an earlier choice", async () => {
    const late = held();
    const { reread, view } = setup(
      late.answer,
      json(diagnostics({ id: "org-b", name: "Loja B" }))
    );
    const first = view.show(STORE);
    await flush();
    await view.show({ id: "org-b", name: "Loja B" });
    late.release(DOWN());
    await first;
    expect(reread()).toBeUndefined();
  });

  it("does not hide the button of the current failure when an earlier answer arrives", async () => {
    const late = held();
    const { reread, view } = setup(late.answer, DOWN());
    const first = view.show(STORE);
    await flush();
    await view.show({ id: "org-b", name: "Loja B" });
    expect(reread()).toBeDefined();
    late.release(json(diagnostics({ id: "org-a", name: "Loja A" })));
    await first;
    expect(reread()).toBeDefined();
  });

  it("keeps the new choice's button state when the answer of a read the button started comes late", async () => {
    const late = held();
    const { reread, read, view } = setup(
      DOWN(),
      late.answer,
      json(diagnostics({ id: "org-b", name: "Loja B" }))
    );
    await view.show(STORE);
    reread()?.click();
    await flush();
    await view.show({ id: "org-b", name: "Loja B" });
    late.release(DOWN());
    await flush();
    expect(reread()).toBeUndefined();
    expect(read).toEqual(["org-b"]);
  });
});
