// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductThumbnail, ThumbnailProvider } from "./product-thumbnail";
import type { ThumbnailTransport } from "./thumbnail-transport";

const connection = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  online: true,
}));

const store = vi.hoisted(() => ({
  open: vi.fn(),
  wipe: vi.fn(),
  write: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: {
    isOnline: () => connection.online,
    subscribe: (listener: () => void) => {
      connection.listeners.add(listener);
      return () => connection.listeners.delete(listener);
    },
  },
}));

vi.mock("../offline/thumbnail-store", () => ({
  openThumbnailDisk: store.open,
  wipeThumbnails: store.wipe,
}));

const CAP = "0199c2d0-0000-7000-8000-0000000000a1";
const OTHER_CAP = "0199c2d0-0000-7000-8000-0000000000a2";

/** The screen's part: the test says which rows are on it. */
class FakeObserver {
  static current: FakeObserver | null = null;
  private readonly elements = new Set<Element>();
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeObserver.current = this;
  }

  observe(element: Element) {
    this.elements.add(element);
  }

  unobserve(element: Element) {
    this.elements.delete(element);
  }

  disconnect() {
    this.elements.clear();
  }

  report(isIntersecting: boolean) {
    this.callback(
      [...this.elements].map(
        (target) =>
          ({ isIntersecting, target }) as unknown as IntersectionObserverEntry
      ),
      this as unknown as IntersectionObserver
    );
  }
}

class DecodedImage {
  src = "";
  decode() {
    return Promise.resolve();
  }
}

const transport = vi.fn<ThumbnailTransport>();

const settle = () =>
  act(async () => {
    for (let round = 0; round < 10; round += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: each round lets the promises of the previous one run
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  });

async function onScreen(...reports: boolean[]) {
  for (const visible of reports) {
    act(() => FakeObserver.current?.report(visible));
  }
  await settle();
}

async function backOnline() {
  connection.online = true;
  act(() => {
    for (const listener of connection.listeners) {
      listener();
    }
  });
  await settle();
}

interface Shown {
  assetId?: string;
  enabled?: boolean;
  namespaceKey?: string | null;
  organizationId?: string;
}

/**
 * One element per capa, the same one on every render, as the screen under the provider is: a row only draws again
 * when the provider or its own data changes.
 */
const rows = new Map<string, ReactElement>();
function rowFor(assetId: string): ReactElement {
  const made = rows.get(assetId) ?? (
    <ProductThumbnail assetId={assetId} name="Boné azul" size={40} />
  );
  rows.set(assetId, made);
  return made;
}

const list = ({
  assetId = CAP,
  enabled = true,
  namespaceKey = null,
  organizationId = "loja-a",
}: Shown) => (
  <ThumbnailProvider
    enabled={enabled}
    namespaceKey={namespaceKey}
    organizationId={organizationId}
    transport={transport}
  >
    {rowFor(assetId)}
  </ThumbnailProvider>
);

async function show(shown: Shown = {}) {
  const view = render(list(shown));
  await settle();
  return {
    text: () => view.container.textContent,
    change: async (next: Shown) => {
      view.rerender(list(next));
      await settle();
    },
    photo: () => view.container.querySelector("img")?.getAttribute("src"),
  };
}

/** What the store of the device calls when the database is wiped from outside. */
async function wipeFromOutside() {
  const onGone = store.open.mock.lastCall?.[1] as () => void;
  act(() => onGone());
  await settle();
}

beforeEach(() => {
  connection.online = true;
  connection.listeners.clear();
  FakeObserver.current = null;
  let urls = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    urls += 1;
    return `blob:https://polaris.test/${urls}`;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  vi.stubGlobal("Image", DecodedImage);
  store.write.mockReset().mockResolvedValue(undefined);
  store.wipe.mockReset().mockResolvedValue(undefined);
  store.open.mockReset().mockImplementation(() =>
    Promise.resolve({
      close: () => undefined,
      has: () => Promise.resolve(new Set<string>()),
      take: () => Promise.resolve(undefined),
      touch: () => Promise.resolve(),
      write: store.write,
    })
  );
  transport.mockReset().mockImplementation(({ ids }) =>
    Promise.resolve({
      items: new Map(
        ids.map((id) => [id, new Blob(["webp"], { type: "image/webp" })])
      ),
      kind: "ok",
    })
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const asked = () => transport.mock.calls.map(([input]) => [...input.ids]);

describe("as fotos e a conexão", () => {
  it("sem conexão não pede nada; quando ela volta, a foto da linha à vista chega", async () => {
    connection.online = false;
    const row = await show();
    await onScreen(true);
    expect(asked()).toEqual([]);

    await backOnline();
    expect(asked()).toEqual([[CAP]]);
    expect(row.photo()).toBeTruthy();
  });

  it.each([
    ["uma vez", [true, false]],
    ["com dois avisos de visível", [true, true, false]],
  ])(
    "linha que entrou na tela (%s) e saiu antes da conexão voltar não é pedida",
    async (_case, reports) => {
      connection.online = false;
      await show();
      await onScreen(...reports);

      await backOnline();
      expect(asked()).toEqual([]);

      await onScreen(true);
      expect(asked()).toEqual([[CAP]]);
    }
  );

  it("capa trocada numa linha à vista: a foto nova é pedida e mostrada", async () => {
    const row = await show();
    await onScreen(true);
    const first = row.photo();

    await row.change({ assetId: OTHER_CAP });
    await onScreen(true);

    expect(asked()).toEqual([[CAP], [OTHER_CAP]]);
    expect(row.photo()).toBeTruthy();
    expect(row.photo()).not.toBe(first);
  });
});

describe("as fotos com a opção desligada", () => {
  it("não pede, não abre o disco e mostra só as iniciais", async () => {
    const row = await show({ enabled: false, namespaceKey: "ana:loja-a" });
    await onScreen(true);

    expect(asked()).toEqual([]);
    expect(store.open).not.toHaveBeenCalled();
    expect(row.photo()).toBeUndefined();
    expect(row.text()).toBe("BO");
  });

  it("desligar com a foto na tela volta para as iniciais", async () => {
    const row = await show();
    await onScreen(true);
    expect(row.photo()).toBeTruthy();

    await row.change({ enabled: false });
    expect(row.photo()).toBeUndefined();
    expect(row.text()).toBe("BO");
  });
});

describe("as fotos guardadas no aparelho", () => {
  it("com cópia da loja no aparelho, a foto que chega é gravada no disco dela", async () => {
    await show({ namespaceKey: "ana:loja-a" });
    await onScreen(true);

    expect(store.open).toHaveBeenCalledWith("ana:loja-a", expect.any(Function));
    expect(store.write.mock.lastCall?.[0]).toBe(CAP);
  });

  it("apagadas por fora (saída, acesso revogado): a memória é largada e o disco não é reaberto", async () => {
    await show({ namespaceKey: "ana:loja-a" });
    await onScreen(true);

    await wipeFromOutside();
    await onScreen(true);

    expect(asked()).toEqual([[CAP], [CAP]]);
    expect(store.open).toHaveBeenCalledTimes(1);
  });

  it("depois de sair e entrar de novo, volta a usar o disco", async () => {
    const row = await show({ namespaceKey: "ana:loja-a" });
    await wipeFromOutside();

    await row.change({ namespaceKey: null });
    await row.change({ namespaceKey: "ana:loja-a" });

    expect(store.open).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      "trocar para uma loja sem cópia no aparelho",
      { namespaceKey: null, organizationId: "loja-b" },
    ],
    [
      "outra pessoa entrar na mesma loja",
      { namespaceKey: "bia:loja-a", organizationId: "loja-a" },
    ],
  ])("%s apaga as fotos da anterior", async (_case, next) => {
    const row = await show({ namespaceKey: "ana:loja-a" });
    expect(store.wipe).not.toHaveBeenCalled();

    await row.change(next);

    expect(store.wipe.mock.calls).toEqual([["ana:loja-a"]]);
  });

  it("a cópia sair de cena na mesma loja não apaga as fotos", async () => {
    const row = await show({ namespaceKey: "ana:loja-a" });

    await row.change({ namespaceKey: null });

    expect(store.wipe).not.toHaveBeenCalled();
  });
});
