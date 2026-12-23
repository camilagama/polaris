import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buttons, byTag, type FakeElement, visibleText } from "./test-dom";
import { fakeImaging, photo } from "./test-imaging";
import {
  type Answer,
  flush,
  json,
  mount,
  OWNER,
  screenContext,
} from "./test-page";

/** Imagens da tela de entrada: a publication made while "Reler as imagens" is in flight keeps its outcome. */

const A = "0199a0a0-0000-7000-8000-00000000000a";
const B = "0199a0a0-0000-7000-8000-00000000000b";

const list = (ids: readonly string[], published: boolean, version: number) =>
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

const shown = (element: FakeElement): boolean =>
  !element.hasAttribute("hidden") &&
  (element.parent === null || shown(element.parent));

const button = (root: FakeElement, text: string) =>
  buttons(root, text).find(shown) as FakeElement;

it("does not cover the publication with Imagens lidas. when the older read answers after it", async () => {
  let release: (response: Response) => void = () => undefined;
  const olderRead: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  const mounted = await mount(
    [
      list([A], false, 4),
      picture,
      olderRead,
      json({ published: true, version: 5 }),
      list([A, B], true, 5),
      picture,
    ],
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
  const input = byTag(mounted.root, "input").find(
    (element) => element.getAttribute("type") === "file"
  ) as FakeElement;
  (input as unknown as { files: File[] }).files = [photo(2000, 2500)];
  input.dispatch("change");
  await settle();
  button(mounted.root, "Revisar").click();

  const reread = button(mounted.root, "Reler as imagens");
  reread.click();
  button(mounted.root, "Publicar imagem").click();
  await settle();
  expect(mounted.document.activeElement?.textContent).toBe("Imagem publicada.");
  expect(reread.getAttribute("aria-disabled")).toBe("true");

  release(list([A], false, 4));
  await settle();

  // the older read ended (its button is free again) and said nothing over the publication
  expect(reread.getAttribute("aria-disabled")).toBe("false");
  expect(visibleText(mounted.root)).not.toContain("Imagens lidas.");
  expect(mounted.document.activeElement?.textContent).toBe("Imagem publicada.");
  expect(visibleText(mounted.root)).toContain("Imagens (2 de 3)");
});
