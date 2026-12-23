import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buttons, byTag, type FakeElement, visibleText } from "./test-dom";
import { fakeImaging, photo } from "./test-imaging";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";
import { LIST_CHANGED, NOT_SENT, REMOVE_EFFECT } from "./views/entry-art";

/**
 * Imagens da tela de entrada: the outcome of a change stays on screen when an older read answers after it, each review
 * takes the focus, a removal whose answer was lost is read back, and an ID the server refused is not sent again.
 */

const A = "0199a0a0-0000-7000-8000-00000000000a";
const B = "0199a0a0-0000-7000-8000-00000000000b";
const SEND_ID = /^[0-9a-f-]{36}$/;

const list = (ids: readonly string[], { published = true, version = 4 } = {}) =>
  json({
    images: ids.map((id, index) => ({
      createdAt: "2026-12-21T02:00:00.000Z",
      focus: "center",
      id,
      position: index,
    })),
    limit: 3,
    published,
    version,
  });

const picture = () =>
  Promise.resolve(
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { "content-type": "image/jpeg" },
    })
  );

let imaging: ReturnType<typeof fakeImaging>;

beforeEach(() => {
  imaging = fakeImaging();
  vi.stubGlobal("createImageBitmap", imaging.createImageBitmap);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A read of the answer's body and the draws take a few turns of the loop. */
async function settle(turns = 8): Promise<void> {
  if (turns > 0) {
    await flush();
    await settle(turns - 1);
  }
}

async function open(answers: Answer[]) {
  const mounted = await mount(
    answers,
    json({
      ...OWNER,
      capabilities: ["platform:read", "platform_content:manage"],
    }),
    undefined,
    screenContext({ screen: "imagens" })
  );
  const make = mounted.document.createElement.bind(mounted.document);
  mounted.document.createElement = (tag: string) =>
    tag === "canvas"
      ? (imaging.document.createElement("canvas") as never)
      : make(tag);
  await settle();
  return mounted;
}

type Mounted = Awaited<ReturnType<typeof open>>;

const shown = (element: FakeElement): boolean =>
  !element.hasAttribute("hidden") &&
  (element.parent === null || shown(element.parent));

const button = (root: FakeElement, text: string) =>
  buttons(root, text).find(shown) as FakeElement;

const named = (root: FakeElement, label: string) =>
  byTag(root, "button").find(
    (element) => element.getAttribute("aria-label") === label
  ) as FakeElement;

async function choose(mounted: Mounted, file: File) {
  const input = byTag(mounted.root, "input").find(
    (element) => element.getAttribute("type") === "file"
  ) as FakeElement;
  (input as unknown as { files: File[] }).files = [file];
  input.dispatch("change");
  await settle();
}

const sentIds = (mounted: Mounted) =>
  mounted.calls
    .filter(
      (call) => call.init.method === "POST" && call.path === "/api/entry-art"
    )
    .map(
      (call) => new Headers(call.init.headers).get("x-entry-art-id") as string
    );

/** A read of the list that answers only when the test says so. */
function heldRead() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

describe("an older read that answers after a change of the list", () => {
  /** "Reler as imagens" is left in flight and the first picture is moved down before it answers. */
  async function moveWhileReading(order: Answer, after: Answer) {
    const late = heldRead();
    const mounted = await open([
      list([A, B], { published: false }),
      picture,
      picture,
      late.answer,
      order,
      after,
    ]);
    button(mounted.root, "Reler as imagens").click();
    named(mounted.root, "Descer imagem 1").click();
    await settle();
    late.release(list([A, B], { published: false }));
    await settle();
    return mounted;
  }

  it("keeps the refusal of the order, and the focus on it", async () => {
    const mounted = await moveWhileReading(
      json({ error: "entry_art_stale" }, 409),
      list([B, A], { published: false, version: 6 })
    );

    expect(alertOf(mounted.root)?.textContent).toBe(LIST_CHANGED);
    expect(mounted.document.activeElement).toBe(alertOf(mounted.root));
    expect(visibleText(mounted.root)).not.toContain("Imagens lidas.");
    expect(
      button(mounted.root, "Reler as imagens").getAttribute("aria-disabled")
    ).toBe("false");
  });

  it("keeps the new position of the picture moved", async () => {
    const mounted = await moveWhileReading(
      json({ published: true, version: 5 }),
      list([B, A], { version: 5 })
    );

    expect(visibleText(mounted.root)).toContain(
      "Imagem movida para a posição 2."
    );
    expect(visibleText(mounted.root)).not.toContain("Imagens lidas.");
  });

  it("keeps the progress of a move still on its way to the server", async () => {
    const late = heldRead();
    const order = heldRead();
    const mounted = await open([
      list([A, B], { published: false }),
      picture,
      picture,
      late.answer,
      order.answer,
      list([A, B], { version: 6 }),
    ]);
    button(mounted.root, "Reler as imagens").click();
    named(mounted.root, "Descer imagem 1").click();
    late.release(list([A, B], { published: false }));
    await settle();

    expect(visibleText(mounted.root)).toContain("Mudando a ordem…");
    expect(visibleText(mounted.root)).not.toContain("Imagens lidas.");

    order.release(json({ error: "entry_art_stale" }, 409));
    await settle();
    expect(alertOf(mounted.root)?.textContent).toBe(LIST_CHANGED);
  });

  it("leaves the focus on a removal review opened meanwhile", async () => {
    const late = heldRead();
    const mounted = await open([
      list([A], { published: false }),
      picture,
      late.answer,
    ]);
    button(mounted.root, "Reler as imagens").click();
    named(mounted.root, "Remover imagem 1").click();
    late.release(list([A], { published: false }));
    await settle();

    expect(mounted.document.activeElement?.textContent).toBe(
      "Remover a imagem 1?"
    );
    expect(visibleText(mounted.root)).not.toContain("Imagens lidas.");
  });

  it("says the pictures were read when nothing changed meanwhile", async () => {
    const mounted = await open([
      list([A], { published: false }),
      picture,
      list([A], { published: false }),
    ]);
    button(mounted.root, "Reler as imagens").click();
    await settle();

    expect(visibleText(mounted.root)).toContain("Imagens lidas.");
  });
});

describe("the focus of each review", () => {
  it("goes to the title of the review before publishing", async () => {
    const mounted = await open([list([])]);
    await choose(mounted, photo(2000, 2500));
    button(mounted.root, "Revisar").click();

    expect(mounted.document.activeElement?.tagName).toBe("h3");
    expect(mounted.document.activeElement?.textContent).toBe(
      "Revise antes de publicar"
    );
    // without it the browser does not focus a heading
    expect(mounted.document.activeElement?.getAttribute("tabindex")).toBe("-1");
  });

  it("goes to the title of the review before removing", async () => {
    const mounted = await open([list([A, B]), picture, picture]);
    named(mounted.root, "Remover imagem 2").click();

    expect(mounted.document.activeElement?.tagName).toBe("h3");
    expect(mounted.document.activeElement?.textContent).toBe(
      "Remover a imagem 2?"
    );
    // without it the browser does not focus a heading
    expect(mounted.document.activeElement?.getAttribute("tabindex")).toBe("-1");
  });
});

describe("a change whose answer does not settle it", () => {
  it("says it was removed when the answer is lost and the picture is no longer listed", async () => {
    const mounted = await open([
      list([A]),
      picture,
      new Error("offline"),
      list([], { version: 5 }),
    ]);
    named(mounted.root, "Remover imagem 1").click();
    button(mounted.root, "Remover imagem").click();
    await settle();

    expect(visibleText(mounted.root)).toContain(
      `Imagem removida. ${REMOVE_EFFECT}`
    );
    expect(alertOf(mounted.root)).toBeUndefined();
  });

  it("sends a new ID after the server says the last one holds other files", async () => {
    const mounted = await open([
      list([]),
      json({ error: "entry_art_conflict" }, 409),
      json({ error: "entry_art_conflict" }, 409),
    ]);
    await choose(mounted, photo(2000, 2500));
    button(mounted.root, "Revisar").click();
    button(mounted.root, "Publicar imagem").click();
    await settle();

    expect(alertOf(mounted.root)?.textContent).toBe(NOT_SENT);
    button(mounted.root, "Publicar imagem").click();
    await settle();

    const [first, second] = sentIds(mounted);
    expect(second).toMatch(SEND_ID);
    expect(second).not.toBe(first);
  });
});
