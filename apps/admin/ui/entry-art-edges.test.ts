import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROBLEM_TEXT } from "./api";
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
import { LIST_CHANGED } from "./views/entry-art";

/**
 * Imagens da tela de entrada at its edges: one change at a time also for who touches a button again, what each
 * button says of itself after a send, the choice that starts over and the preparation that answers late.
 */

const A = "0199a0a0-0000-7000-8000-00000000000a";
const B = "0199a0a0-0000-7000-8000-00000000000b";
const C = "0199a0a0-0000-7000-8000-00000000000c";

const list = (ids: readonly string[], { published = true, version = 4 } = {}) =>
  json({
    images: ids.map((id) => ({ createdAt: "2026-12-21T02:00:00.000Z", id })),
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

/** A change that never answers: the screen stays as it is while it is on its way. */
const never: Answer = () => new Promise<Response>(() => undefined);

let imaging: ReturnType<typeof fakeImaging>;
/** Set by a test to hold the next decode of the chosen file. */
let decodeGate: Promise<void> | null = null;

beforeEach(() => {
  imaging = fakeImaging();
  decodeGate = null;
  vi.stubGlobal("createImageBitmap", async (file: Blob, options: unknown) => {
    const gate = decodeGate;
    decodeGate = null;
    await gate;
    return imaging.createImageBitmap(file, options);
  });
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

const headings = (root: FakeElement) =>
  byTag(root, "h3")
    .filter(shown)
    .map((heading) => heading.textContent);

async function choose(mounted: Mounted, file: File) {
  const input = byTag(mounted.root, "input").find(
    (element) => element.getAttribute("type") === "file"
  ) as FakeElement;
  (input as unknown as { files: File[] }).files = [file];
  input.dispatch("change");
  await settle();
}

const radios = (root: FakeElement) =>
  byTag(root, "input").filter(
    (element) => element.getAttribute("type") === "radio"
  );

/** Picks a framing as a person does; the page prepares the file again. */
function frame(mounted: Mounted, value: string) {
  for (const radio of radios(mounted.root)) {
    radio.checked = radio.getAttribute("value") === value;
  }
  byTag(mounted.root, "fieldset")[0]?.dispatch("change");
}

async function publish(mounted: Mounted) {
  button(mounted.root, "Revisar").click();
  button(mounted.root, "Publicar imagem").click();
  await settle();
}

const callsOf = (mounted: Mounted, method: string, path: string) =>
  mounted.calls.filter(
    (call) => call.init.method === method && call.path === path
  );

describe("the list at its edges", () => {
  it("takes a picture with an ID that is not a UUID for a failed answer", async () => {
    const mounted = await open([list(["nope"]), picture]);

    expect(alertOf(mounted.root)?.textContent).toBe(PROBLEM_TEXT.failed);
  });

  it("says the list changed when the picture to remove is no longer there", async () => {
    const mounted = await open([
      list([A]),
      picture,
      json({ error: "not_found" }, 404),
      list([]),
    ]);
    named(mounted.root, "Remover imagem 1").click();
    button(mounted.root, "Remover imagem").click();
    await settle();

    expect(alertOf(mounted.root)?.textContent).toBe(LIST_CHANGED);
  });

  it("does not read again while a change is on its way", async () => {
    const mounted = await open([
      list([A, B], { published: false }),
      picture,
      picture,
      never,
    ]);
    named(mounted.root, "Descer imagem 1").click();

    button(mounted.root, "Reler as imagens").click();
    await settle();

    expect(callsOf(mounted, "GET", "/api/entry-art")).toHaveLength(1);
  });

  it("sends one move however often the row's button is touched", async () => {
    const mounted = await open([list([A, B]), picture, picture, never]);

    named(mounted.root, "Descer imagem 1").click();
    named(mounted.root, "Descer imagem 1").click();
    await settle();

    expect(callsOf(mounted, "POST", "/api/entry-art/order")).toHaveLength(1);
  });

  it("offers to read again when a preview could not be read", async () => {
    const mounted = await open([list([A]), DOWN]);

    expect(button(mounted.root, "Reler as imagens")).toBeDefined();
  });

  it("closes the removal under review when a picture is moved", async () => {
    const mounted = await open([list([A, B]), picture, picture, never]);
    named(mounted.root, "Remover imagem 2").click();
    expect(headings(mounted.root)).toContain("Remover a imagem 2?");

    named(mounted.root, "Descer imagem 1").click();

    expect(headings(mounted.root)).not.toContain("Remover a imagem 2?");
  });

  it("keeps the removal review while the removal is on its way", async () => {
    const mounted = await open([list([A]), picture, never]);
    named(mounted.root, "Remover imagem 1").click();
    button(mounted.root, "Remover imagem").click();

    button(mounted.root, "Voltar").click();

    expect(headings(mounted.root)).toContain("Remover a imagem 1?");
  });
});

const DOWN = () => Promise.resolve(json({ error: "unavailable" }, 503));

describe("the send at its edges", () => {
  it("opens no review of a send while a move is on its way", async () => {
    const mounted = await open([list([A, B]), picture, picture, never]);
    await choose(mounted, photo(2000, 2500));
    named(mounted.root, "Descer imagem 1").click();
    expect(button(mounted.root, "Revisar").getAttribute("aria-disabled")).toBe(
      "false"
    );

    button(mounted.root, "Revisar").click();

    expect(headings(mounted.root)).not.toContain("Revise antes de publicar");
  });

  it("starts the next picture framed at the centre", async () => {
    const mounted = await open([
      list([]),
      json({ id: A, published: true, version: 5 }, 201),
      list([A]),
      picture,
    ]);
    await choose(mounted, photo(2000, 2500));
    frame(mounted, "top");
    await settle();
    await publish(mounted);
    const [sent] = callsOf(mounted, "POST", "/api/entry-art");
    const form = sent?.init.body as FormData | undefined;
    expect(form?.get("focus")).toBe("top");

    await choose(mounted, photo(2000, 2500));
    button(mounted.root, "Revisar").click();

    const framing = byTag(mounted.root, "dt").find(
      (term) => term.textContent === "Enquadre"
    );
    expect(framing?.parent?.children[1]?.textContent).toBe("Centro");
  });

  it("turns Revisar off while the picture is prepared again", async () => {
    const mounted = await open([list([])]);
    await choose(mounted, photo(2000, 2500));

    frame(mounted, "top");

    expect(button(mounted.root, "Revisar").getAttribute("aria-disabled")).toBe(
      "true"
    );
    await settle();
  });

  it("keeps the last framing chosen when an older preparation answers after it", async () => {
    const mounted = await open([
      list([]),
      json({ error: "entry_art_invalid_image" }, 422),
    ]);
    await choose(mounted, photo(2000, 2500));
    let release: () => void = () => undefined;
    decodeGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    frame(mounted, "top");
    frame(mounted, "right");
    await settle();
    release();
    await settle();

    await publish(mounted);

    const [sent] = callsOf(mounted, "POST", "/api/entry-art");
    const form = sent?.init.body as FormData | undefined;
    expect(form?.get("focus")).toBe("right");
  });

  it("leaves the file button off when the picture sent fills the set", async () => {
    const mounted = await open([
      list([A, B]),
      picture,
      picture,
      json({ id: C, published: true, version: 5 }, 201),
      list([A, B, C]),
      picture,
    ]);
    await choose(mounted, photo(2000, 2500));

    await publish(mounted);

    expect(visibleText(mounted.root)).toContain("Imagem publicada.");
    expect(
      button(mounted.root, "Escolher arquivo").getAttribute("aria-disabled")
    ).toBe("true");
  });

  it("turns Voltar on again after a send the server refused", async () => {
    const mounted = await open([
      list([]),
      json({ error: "entry_art_invalid_image" }, 422),
    ]);
    await choose(mounted, photo(2000, 2500));

    await publish(mounted);

    expect(button(mounted.root, "Voltar").getAttribute("aria-disabled")).toBe(
      "false"
    );
  });

  it("keeps the review of the send while it is on its way", async () => {
    const mounted = await open([list([]), never]);
    await choose(mounted, photo(2000, 2500));
    await publish(mounted);

    button(mounted.root, "Voltar").click();

    expect(headings(mounted.root)).toContain("Revise antes de publicar");
  });
});
