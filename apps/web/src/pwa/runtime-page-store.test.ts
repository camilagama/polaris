// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildInfo } from "./sw";
import { idleWorkSource } from "./update-model";

const NOW = Date.parse("2026-10-28T15:00:00.000Z");

const urgentBuild = (id: string): BuildInfo => ({
  activatedAt: null,
  id,
  publishedAt: null,
  seenAt: null,
  urgent: true,
  workerId: id,
});

/** A worker that says which build it serves on the port the page sends. */
const workerOf = (build: BuildInfo) => ({
  addEventListener: () => undefined,
  postMessage: vi.fn((_message: unknown, ports?: MessagePort[]) => {
    ports?.[0]?.postMessage(build);
  }),
  state: "installed",
});

/** The page under a worker, with a newer urgent one already waiting. */
function pageWithWaitingBuild() {
  const takeOvers: (() => void)[] = [];
  const container = {
    addEventListener: (_type: string, listener: () => void) => {
      takeOvers.push(listener);
    },
    controller: workerOf(urgentBuild("old")),
    removeEventListener: () => undefined,
  };
  const registration = {
    addEventListener: () => undefined,
    installing: null,
    removeEventListener: () => undefined,
    waiting: workerOf(urgentBuild("new")),
  };
  const changeController = () => {
    for (const listener of takeOvers) {
      listener();
    }
  };
  return { changeController, container, registration };
}

async function storeOfThePage(serviceWorker: unknown) {
  vi.stubGlobal("navigator", { serviceWorker });
  const { getUpdateStore } = await import("./runtime");
  const store = getUpdateStore();
  if (!store) {
    throw new Error("the page has a service worker: it needs a store");
  }
  store.setWorkSource(idleWorkSource);
  return store;
}

async function pageReadyToSwap() {
  const page = pageWithWaitingBuild();
  const store = await storeOfThePage(page.container);
  await store.attach(page.registration);
  await vi.waitFor(() => expect(store.getSnapshot().pending).not.toBeNull());
  return { ...page, store };
}

let reload: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.resetModules();
  reload = vi
    .spyOn(window.location, "reload")
    .mockImplementation(() => undefined);
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

describe("the update store of the running page", () => {
  it("is one for the whole page: who attaches and who reads see the same", async () => {
    vi.stubGlobal("navigator", {
      serviceWorker: pageWithWaitingBuild().container,
    });
    const { getUpdateStore } = await import("./runtime");

    expect(getUpdateStore()).toBe(getUpdateStore());
  });

  it("does not exist in a browser with no service worker", async () => {
    vi.stubGlobal("navigator", {});
    const { getUpdateStore } = await import("./runtime");

    expect(getUpdateStore()).toBeNull();
  });

  it("knows the build of a page with no worker yet from the page itself", async () => {
    document.head.innerHTML = '<meta name="polaris-build" content="abc123">';

    const store = await storeOfThePage({ controller: null });

    expect(store.getSnapshot().current?.id).toBe("abc123");
  });

  it("swaps to the waiting build and reloads the page once it took over", async () => {
    const { changeController, registration, store } = await pageReadyToSwap();

    await expect(store.trySwap("hidden")).resolves.toBe(true);
    expect(registration.waiting.postMessage).toHaveBeenCalledWith({
      type: "SKIP_WAITING",
    });
    expect(reload).not.toHaveBeenCalled();
    changeController();

    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("holds the swap while a dialog is open: what is in it would be lost", async () => {
    const { registration, store } = await pageReadyToSwap();
    document.body.innerHTML = "<dialog open></dialog>";

    await expect(store.trySwap("hidden")).resolves.toBe(false);
    expect(registration.waiting.postMessage).not.toHaveBeenCalledWith({
      type: "SKIP_WAITING",
    });
  });

  it.each([
    { kept: true, moment: "idle" as const },
    { kept: false, moment: "hidden" as const },
    { kept: false, moment: "return" as const },
  ])(
    "keeps the scroll for the reload only on the idle swap ($moment)",
    async ({ kept, moment }) => {
      const { changeController, store } = await pageReadyToSwap();

      await store.trySwap(moment);
      changeController();
      await vi.waitFor(() => expect(reload).toHaveBeenCalled());

      expect("polarisSwapScroll" in (window.history.state ?? {})).toBe(kept);
    }
  );
});
