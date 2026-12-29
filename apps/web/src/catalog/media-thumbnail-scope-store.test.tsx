// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OfflineRuntime } from "../offline/runtime/offline-runtime";
import { RuntimeContext } from "../offline/runtime/runtime-context";
import { MediaThumbnailScope } from "./media-thumbnail-scope";
import { ProductThumbnail } from "./product-thumbnail";
import type { ThumbnailTransport } from "./thumbnail-transport";

const organization = vi.hoisted(() => ({ mediaThumbs: true }));
const disk = vi.hoisted(() => ({ open: vi.fn(), write: vi.fn() }));
const server = vi.hoisted(() => ({ ask: vi.fn() }));

vi.mock("../lib/current-organization", () => ({
  useOrganizationLoad: () => ({ mediaThumbs: organization.mediaThumbs }),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserConnection: {
    isOnline: () => true,
    subscribe: () => () => undefined,
  },
}));

vi.mock("../offline/thumbnail-store", () => ({
  openThumbnailDisk: disk.open,
  wipeThumbnails: () => Promise.resolve(),
}));

vi.mock("./thumbnail-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./thumbnail-transport")>()),
  createThumbnailTransport: () => server.ask,
}));

const CAP = "0199c2d0-0000-7000-8000-0000000000a1";
const BLOB_URL = /^blob:/;

class DecodedImage {
  src = "";
  decode() {
    return Promise.resolve();
  }
}

/** The offline copy of one store on the device, closed until the test opens it. */
function deviceCopy(organizationId: string) {
  const listeners = new Set<() => void>();
  let snapshot = { open: false };
  const set = (open: boolean) => {
    snapshot = { open };
    for (const listener of listeners) {
      listener();
    }
  };
  const runtime = {
    getSnapshot: () => snapshot,
    namespaceKey: (id: string) =>
      snapshot.open && id === organizationId ? `ana:${id}` : null,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as OfflineRuntime;
  return { close: () => set(false), open: () => set(true), runtime };
}

const settle = () =>
  act(async () => {
    for (let round = 0; round < 10; round += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: each round lets the promises of the previous one run
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  });

async function showRow(runtime: OfflineRuntime | null) {
  const view = render(
    <RuntimeContext.Provider value={runtime}>
      <MediaThumbnailScope organizationId="loja-a">
        <ProductThumbnail assetId={CAP} name="Boné azul" size={40} />
      </MediaThumbnailScope>
    </RuntimeContext.Provider>
  );
  await settle();
  return {
    photo: () => view.container.querySelector("img"),
    text: () => view.container.textContent,
  };
}

const asked = () =>
  server.ask.mock.calls.map(([input]) => ({
    ids: [...input.ids],
    organizationId: input.organizationId,
  }));

beforeEach(() => {
  organization.mediaThumbs = true;
  let urls = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    urls += 1;
    return `blob:https://polaris.test/${urls}`;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  // with no observer every row counts as on screen
  vi.stubGlobal("IntersectionObserver", undefined);
  vi.stubGlobal("Image", DecodedImage);
  disk.write.mockReset().mockResolvedValue(undefined);
  disk.open.mockReset().mockImplementation(() =>
    Promise.resolve({
      close: () => undefined,
      has: () => Promise.resolve(new Set<string>()),
      take: () => Promise.resolve(undefined),
      touch: () => Promise.resolve(),
      write: disk.write,
    })
  );
  server.ask
    .mockReset()
    .mockImplementation(({ ids }: Parameters<ThumbnailTransport>[0]) =>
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

describe("as miniaturas da loja da página", () => {
  it("com a função desligada no servidor, a linha fica nas iniciais e nada é pedido nem aberto no aparelho", async () => {
    organization.mediaThumbs = false;
    const copy = deviceCopy("loja-a");
    copy.open();

    const row = await showRow(copy.runtime);

    expect(row.text()).toBe("BO");
    expect(row.photo()).toBeNull();
    expect(asked()).toEqual([]);
    expect(disk.open).not.toHaveBeenCalled();
  });

  it("com a função ligada, a foto é pedida à loja da página e aparece na linha", async () => {
    const row = await showRow(null);

    expect(asked()).toEqual([{ ids: [CAP], organizationId: "loja-a" }]);
    expect(row.photo()?.getAttribute("src")).toMatch(BLOB_URL);
    expect(row.photo()?.hasAttribute("data-loaded")).toBe(true);
  });

  it("sem cópia da loja no aparelho, a foto aparece e nada é guardado nele", async () => {
    const otherStore = deviceCopy("loja-b");
    otherStore.open();

    const row = await showRow(otherStore.runtime);

    expect(row.photo()).not.toBeNull();
    expect(disk.open).not.toHaveBeenCalled();
  });

  it("o que fica no aparelho acompanha a cópia da loja: guarda quando ela abre e para quando ela fecha", async () => {
    const copy = deviceCopy("loja-a");
    await showRow(copy.runtime);
    expect(disk.open).not.toHaveBeenCalled();

    act(() => copy.open());
    await settle();
    expect(disk.open.mock.calls.map(([key]) => key)).toEqual(["ana:loja-a"]);
    expect(disk.write.mock.calls.map(([id]) => id)).toEqual([CAP]);

    disk.write.mockClear();
    server.ask.mockClear();
    act(() => copy.close());
    await settle();
    expect(asked()).toEqual([{ ids: [CAP], organizationId: "loja-a" }]);
    expect(disk.write).not.toHaveBeenCalled();
  });
});
