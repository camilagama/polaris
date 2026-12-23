import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  allElements,
  buttons,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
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
import {
  LIST_CHANGED,
  NOT_PUBLISHED,
  NOT_SENT,
  ORDER_UNREAD,
  REMOVE_EFFECT,
  REMOVE_UNREAD,
  SEND_UNKNOWN,
  SEND_UNREAD,
} from "./views/entry-art";

/**
 * Imagens da tela de entrada (ADR 0108): the list in its order, the send in two steps, the move by button and the
 * removal in two steps. The server decides the limit and the order; the page shows what it answers.
 */

const A = "0199a0a0-0000-7000-8000-00000000000a";
const B = "0199a0a0-0000-7000-8000-00000000000b";
const C = "0199a0a0-0000-7000-8000-00000000000c";
const SEND_ID = /^[0-9a-f-]{36}$/;
const LIMIT_TEXT = "Limite de 3 imagens. Remova uma para enviar outra.";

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

const images = (count: number): Answer[] =>
  Array.from({ length: count }, () => picture);

let imaging: ReturnType<typeof fakeImaging>;

beforeEach(() => {
  imaging = fakeImaging();
  vi.stubGlobal("createImageBitmap", imaging.createImageBitmap);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A read of the answer's body and the draws take a few turns of the loop. */
async function settle(turns = 8): Promise<void> {
  if (turns > 0) {
    await flush();
    await settle(turns - 1);
  }
}

async function open(
  answers: Answer[],
  capabilities: string[] = ["platform:read", "platform_content:manage"]
) {
  const mounted = await mount(
    answers,
    json({ ...OWNER, capabilities }),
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

const button = (root: FakeElement, text: string, at = 0) =>
  buttons(root, text).filter(shown)[at] as FakeElement;

const named = (root: FakeElement, label: string) =>
  byTag(root, "button").find(
    (element) => element.getAttribute("aria-label") === label
  ) as FakeElement;

const headings = (root: FakeElement) =>
  [...byTag(root, "h2"), ...byTag(root, "h3")]
    .filter(shown)
    .map((heading) => heading.textContent);

const fileInput = (root: FakeElement) =>
  byTag(root, "input").find(
    (input) => input.getAttribute("type") === "file"
  ) as FakeElement;

async function choose(mounted: Mounted, file: File) {
  const input = fileInput(mounted.root);
  (input as unknown as { files: File[] }).files = [file];
  input.dispatch("change");
  await settle();
}

async function frame(mounted: Mounted, value: string) {
  const radios = byTag(mounted.root, "input").filter(
    (input) => input.getAttribute("type") === "radio"
  );
  for (const radio of radios) {
    radio.checked = radio.getAttribute("value") === value;
  }
  const fieldset = byTag(mounted.root, "fieldset")[0] as FakeElement;
  fieldset.dispatch("change");
  await settle();
}

async function publish(mounted: Mounted) {
  button(mounted.root, "Revisar").click();
  button(mounted.root, "Publicar imagem").click();
  await settle();
}

const paths = (mounted: Mounted) =>
  mounted.calls.map((call) => `${call.init.method} ${call.path}`);

const sends = (mounted: Mounted) =>
  mounted.calls.filter(
    (call) => call.init.method === "POST" && call.path === "/api/entry-art"
  );

const idOf = (call: Mounted["calls"][number]) =>
  new Headers(call.init.headers).get("x-entry-art-id") ?? "";

describe("the list", () => {
  it("shows the pictures in order, each with its thumbnail, its day in Brasília and the moves that exist", async () => {
    const mounted = await open([list([A, B]), ...images(2)]);

    expect(headings(mounted.root)).toEqual([
      "Imagens (2 de 3)",
      "Enviar imagem",
    ]);
    // 02:00 UTC of the 21st is still the 20th in Brasília
    expect(visibleText(mounted.root)).toContain(
      "Imagem 1Enviada em 20/12/2026"
    );
    expect(
      byTag(mounted.root, "img").map((image) => [
        image.getAttribute("src")?.startsWith("blob:"),
        image.getAttribute("width"),
        image.getAttribute("height"),
      ])
    ).toEqual([
      [true, "64", "80"],
      [true, "64", "80"],
    ]);
    expect(
      byTag(mounted.root, "button")
        .map((element) => element.getAttribute("aria-label"))
        .filter(Boolean)
    ).toEqual([
      "Descer imagem 1",
      "Remover imagem 1",
      "Subir imagem 2",
      "Remover imagem 2",
    ]);
    expect(paths(mounted)).toEqual([
      "GET /api/whoami",
      "GET /api/entry-art",
      `GET /api/entry-art/${A}/image`,
      `GET /api/entry-art/${B}/image`,
    ]);
  });

  it("asks nothing and shows the refusal to an operator without the capability", async () => {
    const mounted = await open([], ["platform:read"]);

    expect(visibleText(mounted.root)).toContain("Sem permissão para isto.");
    expect(paths(mounted)).toEqual(["GET /api/whoami"]);
  });

  it("says when the entry screen still shows the list before, and reads again on demand", async () => {
    const mounted = await open([list([], { published: false }), list([])]);

    expect(visibleText(mounted.root)).toContain(NOT_PUBLISHED);
    button(mounted.root, "Reler as imagens").click();
    await settle();
    expect(visibleText(mounted.root)).not.toContain(NOT_PUBLISHED);
    expect(buttons(mounted.root, "Reler as imagens").filter(shown)).toEqual([]);
  });

  it("offers to read again after a failed read", async () => {
    const mounted = await open([
      json({ error: "internal_error" }, 500),
      list([A]),
      ...images(1),
    ]);

    expect(alertOf(mounted.root)?.textContent).toContain("Erro no Admin");
    button(mounted.root, "Reler as imagens").click();
    await settle();
    expect(headings(mounted.root)).toContain("Imagens (1 de 3)");
    expect(alertOf(mounted.root)).toBeUndefined();
  });

  it("offers no new read when reading again does not fix it", async () => {
    const mounted = await open([json({ error: "forbidden" }, 403)]);

    expect(alertOf(mounted.root)?.textContent).toBe("Sem permissão para isto.");
    expect(buttons(mounted.root, "Reler as imagens").filter(shown)).toEqual([]);
  });
});

describe("the limit of three", () => {
  it("opens the file picker while there is room for one more", async () => {
    const mounted = await open([list([A, B]), ...images(2)]);
    const pick = button(mounted.root, "Escolher arquivo");
    const opened = vi.fn();
    fileInput(mounted.root).addEventListener("click", opened);

    expect(pick.getAttribute("aria-disabled")).toBe("false");
    pick.click();
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("turns the send off, says why and takes no file", async () => {
    const mounted = await open([list([A, B, C]), ...images(3)]);
    const pick = button(mounted.root, "Escolher arquivo");
    const input = fileInput(mounted.root);
    const opened = vi.fn();
    input.addEventListener("click", opened);

    expect(pick.getAttribute("aria-disabled")).toBe("true");
    expect(pick.getAttribute("aria-describedby")).toContain("imagens-limite");
    expect(visibleText(mounted.root)).toContain(LIMIT_TEXT);
    pick.click();
    expect(opened).not.toHaveBeenCalled();
    await choose(mounted, photo(2000, 2500));
    expect(imaging.decodes).toEqual([]);
  });

  it("says the same sentence when the server refuses with 409, and reads the list again", async () => {
    const mounted = await open([
      list([A, B]),
      ...images(2),
      json({ error: "entry_art_limit" }, 409),
      list([A, B, C]),
      ...images(1),
    ]);
    await choose(mounted, photo(2000, 2500));
    await publish(mounted);

    expect(alertOf(mounted.root)?.textContent).toBe(LIMIT_TEXT);
    expect(headings(mounted.root)).toContain("Imagens (3 de 3)");
    expect(buttons(mounted.root, "Revisar").filter(shown)).toEqual([]);
  });
});

describe("what the browser refuses", () => {
  it.each([
    [
      photo(2000, 2500, { type: "image/gif" }),
      "Formato não aceito. Envie JPG, PNG ou WebP.",
    ],
    [
      photo(2000, 2500, { bytes: 10 * 1024 * 1024 + 1 }),
      "Arquivo grande demais. Envie até 10 MB.",
    ],
    [
      photo(1199, 2000),
      "Imagem pequena demais. Envie com pelo menos 1200 × 1500 px.",
    ],
  ])("is said, with nothing sent", async (file, text) => {
    const mounted = await open([list([])]);
    await choose(mounted, file);

    expect(alertOf(mounted.root)?.textContent).toBe(text);
    expect(buttons(mounted.root, "Revisar").filter(shown)).toEqual([]);
    expect(sends(mounted)).toEqual([]);
  });
});

describe("the send", () => {
  it("previews the 4:5 box, reviews it and publishes the two files with the framing", async () => {
    const mounted = await open([
      list([A]),
      ...images(1),
      json({ id: B, published: true, version: 5 }, 201),
      list([A, B]),
      ...images(1),
    ]);
    await choose(mounted, photo(4000, 3000));

    const preview = byTag(mounted.root, "img").at(-1) as FakeElement;
    expect([
      preview.getAttribute("width"),
      preview.getAttribute("height"),
    ]).toEqual(["240", "300"]);
    await frame(mounted, "right");
    button(mounted.root, "Revisar").click();
    expect(headings(mounted.root)).toContain("Revise antes de publicar");
    expect(visibleText(mounted.root)).toContain("EnquadreDireita");
    expect(sends(mounted)).toEqual([]);
    button(mounted.root, "Publicar imagem").click();
    expect(buttons(mounted.root, "Publicando…")).toHaveLength(1);
    await settle();

    const [sent] = sends(mounted);
    const form = sent?.init.body as FormData;
    expect([...form.keys()]).toEqual(["focus", "large", "small"]);
    expect(form.get("focus")).toBe("right");
    expect((form.get("large") as Blob).type).toBe("image/jpeg");
    expect(idOf(sent as Mounted["calls"][number])).toMatch(SEND_ID);
    expect(new Headers(sent?.init.headers).has("content-type")).toBe(false);
    // the last large file drawn is the one of the framing on the right
    expect(imaging.drawn.at(-2)?.box).toEqual([1600, 0, 2400, 3000]);
    expect(visibleText(mounted.root)).toContain("Imagem publicada.");
    expect(headings(mounted.root)).toEqual([
      "Imagens (2 de 3)",
      "Enviar imagem",
    ]);
    expect(buttons(mounted.root, "Revisar").filter(shown)).toEqual([]);
  });

  it("goes back from the review to the framing, with the focus on Revisar", async () => {
    const mounted = await open([list([])]);
    await choose(mounted, photo(2000, 2500));
    button(mounted.root, "Revisar").click();
    button(mounted.root, "Voltar").click();

    expect(headings(mounted.root)).not.toContain("Revise antes de publicar");
    expect(mounted.document.activeElement).toBe(
      button(mounted.root, "Revisar")
    );
  });

  it.each([413, 422])(
    "says it was not sent after a %i, and sends the same ID again",
    async (status) => {
      const mounted = await open([
        list([]),
        json({ error: "entry_art_invalid_image" }, status),
        json({ error: "entry_art_invalid_image" }, status),
      ]);
      await choose(mounted, photo(2000, 2500));
      await publish(mounted);

      expect(alertOf(mounted.root)?.textContent).toBe(NOT_SENT);
      button(mounted.root, "Publicar imagem").click();
      await settle();
      const [first, second] = sends(mounted) as Mounted["calls"];
      expect(idOf(second as Mounted["calls"][number])).toBe(
        idOf(first as Mounted["calls"][number])
      );
    }
  );

  it("does not claim either way when the answer is lost, and repeating keeps the ID", async () => {
    const mounted = await open([
      list([]),
      new Error("offline"),
      list([]),
      new Error("offline"),
      new Error("offline"),
    ]);
    await choose(mounted, photo(2000, 2500));
    await publish(mounted);

    expect(alertOf(mounted.root)?.textContent).toBe(SEND_UNKNOWN);
    button(mounted.root, "Publicar imagem").click();
    await settle();
    const [first, second] = sends(mounted) as Mounted["calls"];
    expect(idOf(second as Mounted["calls"][number])).toBe(
      idOf(first as Mounted["calls"][number])
    );
  });

  it("says it was published when the lost answer's picture is in the list", async () => {
    let mounted: Mounted | null = null;
    const arrived: Answer = () =>
      Promise.resolve(
        list([idOf(sends(mounted as Mounted)[0] as Mounted["calls"][number])])
      );
    mounted = await open([
      list([]),
      new Error("offline"),
      arrived,
      ...images(1),
    ]);
    await choose(mounted, photo(2000, 2500));
    await publish(mounted);

    expect(visibleText(mounted.root)).toContain("Imagem publicada.");
    expect(alertOf(mounted.root)).toBeUndefined();
  });

  it("does not say published while the entry screen still shows the list before", async () => {
    const mounted = await open([
      list([]),
      json({ id: A, published: false, version: 5 }, 201),
      list([A], { published: false }),
      ...images(1),
    ]);
    await choose(mounted, photo(2000, 2500));
    await publish(mounted);

    expect(visibleText(mounted.root)).toContain("Imagem enviada.");
    expect(visibleText(mounted.root)).toContain(NOT_PUBLISHED);
    expect(visibleText(mounted.root)).not.toContain("Imagem publicada.");
  });

  it("says the picture arrived and the list was not read again", async () => {
    const mounted = await open([
      list([]),
      json({ id: A, published: true, version: 5 }, 201),
      new Error("offline"),
    ]);
    await choose(mounted, photo(2000, 2500));
    await publish(mounted);

    expect(visibleText(mounted.root)).toContain(SEND_UNREAD);
    expect(buttons(mounted.root, "Revisar").filter(shown)).toEqual([]);
  });

  it("says the limit, not to send again, when others filled the set and the answer was lost", async () => {
    const mounted = await open([
      list([A, B]),
      ...images(2),
      new Error("offline"),
      list([A, B, C]),
      ...images(1),
    ]);
    await choose(mounted, photo(2000, 2500));
    await publish(mounted);

    expect(visibleText(mounted.root)).toContain(LIMIT_TEXT);
    expect(visibleText(mounted.root)).not.toContain(SEND_UNKNOWN);
    expect(buttons(mounted.root, "Publicar imagem").filter(shown)).toEqual([]);
  });

  it("turns the rows and the file button off while the send is in flight", async () => {
    let answer: (response: Response) => void = () => undefined;
    const held: Answer = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    const mounted = await open([
      list([A]),
      ...images(1),
      held,
      list([A, B]),
      ...images(1),
    ]);
    await choose(mounted, photo(2000, 2500));
    await publish(mounted);
    const off = () =>
      [
        named(mounted.root, "Remover imagem 1"),
        button(mounted.root, "Escolher arquivo"),
      ].map((element) => element.getAttribute("aria-disabled"));

    expect(off()).toEqual(["true", "true"]);
    answer(json({ id: B, published: true, version: 5 }, 201));
    await settle();
    expect(off()).toEqual(["false", "false"]);
  });
});

describe("the order, by button", () => {
  it("sends the whole order with its version and keeps the focus on the picture moved", async () => {
    const mounted = await open([
      list([A, B, C]),
      ...images(3),
      json({ published: true, version: 5 }),
      list([B, A, C], { version: 5 }),
    ]);
    named(mounted.root, "Descer imagem 1").click();
    await settle();

    const order = mounted.calls.find(
      (call) => call.path === "/api/entry-art/order"
    );
    expect(JSON.parse(String(order?.init.body))).toEqual({
      expectedVersion: 4,
      ids: [B, A, C],
    });
    expect(mounted.document.activeElement).toBe(
      named(mounted.root, "Descer imagem 2")
    );
    expect(visibleText(mounted.root)).toContain(
      "Imagem movida para a posição 2."
    );
  });

  it("goes to the other button when the picture reaches an end", async () => {
    const mounted = await open([
      list([A, B]),
      ...images(2),
      json({ published: true, version: 5 }),
      list([B, A], { version: 5 }),
    ]);
    named(mounted.root, "Subir imagem 2").click();
    await settle();

    expect(mounted.document.activeElement).toBe(
      named(mounted.root, "Descer imagem 1")
    );
  });

  it("says the list changed on a stale version and shows the new one", async () => {
    const mounted = await open([
      list([A, B]),
      ...images(2),
      json({ error: "entry_art_stale" }, 409),
      list([B], { version: 6 }),
    ]);
    named(mounted.root, "Descer imagem 1").click();
    await settle();

    expect(alertOf(mounted.root)?.textContent).toBe(LIST_CHANGED);
    expect(headings(mounted.root)).toContain("Imagens (1 de 3)");
  });

  it("claims no new position when the list was not read again", async () => {
    const mounted = await open([
      list([A, B]),
      ...images(2),
      json({ published: true, version: 5 }),
      new Error("offline"),
    ]);
    named(mounted.root, "Descer imagem 1").click();
    await settle();

    expect(alertOf(mounted.root)?.textContent).toBe(ORDER_UNREAD);
    expect(visibleText(mounted.root)).not.toContain("Imagem movida");
  });

  it("frames the chosen file again while a move is in flight", async () => {
    const held: Answer = () => new Promise<Response>(() => undefined);
    const mounted = await open([list([A, B]), ...images(2), held]);
    await choose(mounted, photo(4000, 3000));
    named(mounted.root, "Descer imagem 1").click();
    await frame(mounted, "right");

    expect(imaging.drawn.at(-2)?.box).toEqual([1600, 0, 2400, 3000]);
  });

  it("keeps the newer list and its thumbnails when an older read answers after it", async () => {
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    let answer: (response: Response) => void = () => undefined;
    const late: Answer = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    const mounted = await open([
      list([A, B], { published: false }),
      ...images(2),
      late,
      json({ published: true, version: 5 }),
      list([B, A], { version: 5 }),
    ]);
    button(mounted.root, "Reler as imagens").click();
    named(mounted.root, "Descer imagem 1").click();
    await settle();
    answer(list([A], { version: 4 }));
    await settle();

    expect(headings(mounted.root)).toContain("Imagens (2 de 3)");
    expect(byTag(mounted.root, "img")).toHaveLength(2);
    expect(revoked).not.toHaveBeenCalled();
  });
});

describe("the removal, in two steps", () => {
  it("asks first, and goes back to the button that asked", async () => {
    const mounted = await open([list([A, B]), ...images(2)]);
    named(mounted.root, "Remover imagem 2").click();

    expect(headings(mounted.root)).toContain("Remover a imagem 2?");
    expect(visibleText(mounted.root)).toContain(REMOVE_EFFECT);
    expect(paths(mounted).filter((path) => path.startsWith("DELETE"))).toEqual(
      []
    );
    button(mounted.root, "Voltar").click();
    expect(headings(mounted.root)).not.toContain("Remover a imagem 2?");
    expect(mounted.document.activeElement).toBe(
      named(mounted.root, "Remover imagem 2")
    );
  });

  it("removes by the version read and frees the thumbnail", async () => {
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    const mounted = await open([
      list([A]),
      ...images(1),
      json({ published: true, version: 5 }),
      list([], { version: 5 }),
    ]);
    named(mounted.root, "Remover imagem 1").click();
    button(mounted.root, "Remover imagem").click();
    await settle();

    expect(paths(mounted)).toContain(
      `DELETE /api/entry-art/${A}?expectedVersion=4`
    );
    expect(visibleText(mounted.root)).toContain(
      `Imagem removida. ${REMOVE_EFFECT}`
    );
    expect(headings(mounted.root)).toContain("Imagens (0 de 3)");
    expect(revoked).toHaveBeenCalledTimes(1);
    expect(byTag(mounted.root, "img")).toEqual([]);
  });

  it("says the removal was done and the list was not read again", async () => {
    const mounted = await open([
      list([A]),
      ...images(1),
      json({ published: true, version: 5 }),
      new Error("offline"),
    ]);
    named(mounted.root, "Remover imagem 1").click();
    button(mounted.root, "Remover imagem").click();
    await settle();

    expect(alertOf(mounted.root)?.textContent).toBe(REMOVE_UNREAD);
    expect(visibleText(mounted.root)).not.toContain(REMOVE_EFFECT);
  });

  it("does not say it was removed while the picture is still listed", async () => {
    const mounted = await open([
      list([A]),
      ...images(1),
      new Error("offline"),
      list([A]),
    ]);
    named(mounted.root, "Remover imagem 1").click();
    button(mounted.root, "Remover imagem").click();
    await settle();

    expect(alertOf(mounted.root)?.textContent).toContain(
      "Não deu para confirmar a remoção."
    );
    expect(
      allElements(mounted.root).filter((element) =>
        element.textContent.startsWith("Imagem removida")
      )
    ).toEqual([]);
  });
});
