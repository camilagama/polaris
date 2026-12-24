import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { mountAdmin } from "./app";

/**
 * The script of the page: what it reads from the root the Worker wrote and what it hands to the screen. The screen
 * itself is replaced, so what it receives is seen as it was handed over.
 */

const ID = "0199a0a0-0000-7000-8000-000000000001";
const STORE = "0199a0a0-0000-7000-8000-000000000002";

const mount = vi.fn<typeof mountAdmin>();

afterEach(() => {
  vi.doUnmock("./app");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

beforeEach(() => {
  mount.mockReset();
});

interface Menu {
  contains: () => boolean;
  open: boolean;
  querySelector: () => null;
}

async function load(
  attributes: Readonly<Record<string, string>> | null,
  menus: Menu[] = []
) {
  const root =
    attributes === null
      ? null
      : { getAttribute: (name: string) => attributes[name] ?? null };
  const operator = {};
  const listeners = new Map<string, (event: unknown) => void>();
  const location = { assign: vi.fn(), replace: vi.fn() };
  vi.stubGlobal("document", {
    activeElement: null,
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    },
    body: {},
    getElementById: (id: string) => (id === "admin" ? root : null),
    querySelector: (selector: string) =>
      selector === "[data-operador]" ? operator : null,
    querySelectorAll: () => menus,
  });
  vi.stubGlobal("window", { location });
  vi.resetModules();
  vi.doMock("./app", () => ({ mountAdmin: mount }));
  await vi.importActual("./main");
  return { listeners, location, operator, root };
}

async function contextOf(attributes: Readonly<Record<string, string>>) {
  await load({ "data-tela": "caso", ...attributes });
  return mount.mock.calls[0]?.[3];
}

async function navigateOf() {
  const page = await load({ "data-tela": "caso" });
  const navigate = mount.mock.calls[0]?.[4];
  if (navigate === undefined) {
    throw new Error("the screen was not mounted");
  }
  return { ...page, navigate };
}

describe("what the script reads from the root", () => {
  it.each([
    ["production", "production"],
    ["staging", "staging"],
    ["preview", "unknown"],
  ])("takes the environment %s as %s", async (written, environment) => {
    const context = await contextOf({ "data-ambiente": written });

    expect(context?.environment).toBe(environment);
  });

  it("says the environment is unknown when the root does not say", async () => {
    const context = await contextOf({});

    expect(context?.environment).toBe("unknown");
  });

  it("keeps the screen, the two ids and the two lists of keys, each from its own attribute", async () => {
    const context = await contextOf({
      "data-chaves-limite": "goals.active.max images.per_product.max",
      "data-chaves-recurso": "offline.write public_catalog",
      "data-id": ID,
      "data-loja": STORE,
    });

    expect(context).toMatchObject({
      flagKeys: ["offline.write", "public_catalog"],
      id: ID,
      limitKeys: ["goals.active.max", "images.per_product.max"],
      screen: "caso",
      store: STORE,
    });
  });

  it.each([
    ["fechados", "fechados"],
    ["abertos", "abertos"],
  ])("takes the list %s as %s", async (written, listState) => {
    const context = await contextOf({ "data-estado": written });

    expect(context?.listState).toBe(listState);
  });

  it("shows the open list when the root names none", async () => {
    const context = await contextOf({});

    expect(context?.listState).toBe("abertos");
  });

  it("names the purge tab only when the Worker wrote it", async () => {
    expect((await contextOf({ "data-acao": "purge" }))?.action).toBe("purge");
    mount.mockReset();
    const plain = await contextOf({});
    expect(mount).toHaveBeenCalledTimes(1);
    expect(plain?.action).toBeUndefined();
  });
});

describe("what the script hands to the screen", () => {
  it("mounts on the root with the slot of the operator", async () => {
    const { operator, root } = await load({ "data-tela": "inicio" });

    expect(mount).toHaveBeenCalledTimes(1);
    expect(mount.mock.calls[0]?.[0]).toBe(root);
    expect(mount.mock.calls[0]?.[5]).toBe(operator);
  });

  it.each([
    ["there is no root", null],
    ["the root names no screen", {}],
  ])("mounts nothing when %s", async (_name, attributes) => {
    await load(attributes);

    expect(mount).not.toHaveBeenCalled();
  });

  it("sends each request with its method and body, not the path alone", async () => {
    const send = vi.fn(() => Promise.resolve(new Response("{}")));
    vi.stubGlobal("fetch", send);
    await load({ "data-tela": "inicio" });
    const init = { body: "{}", method: "POST" };

    await mount.mock.calls[0]?.[1]("/api/x", init);

    expect(send).toHaveBeenCalledWith("/api/x", init);
  });

  it("gives the screen the current time", async () => {
    const now = new Date("2026-10-28T15:07:00.000Z");
    vi.useFakeTimers({ now, toFake: ["Date"] });
    await load({ "data-tela": "inicio" });

    expect(mount.mock.calls[0]?.[2]().toISOString()).toBe(now.toISOString());
  });
});

describe("where a screen may send the browser", () => {
  it.each([
    "/",
    `/lojas/${ID}`,
    `/casos/${ID}`,
    `/incidentes/${ID}`,
    `/privacidade/${ID}`,
  ])("goes to %s, keeping the way back", async (path) => {
    const { location, navigate } = await navigateOf();

    navigate(path);

    expect(location.assign).toHaveBeenCalledWith(path);
    expect(location.replace).not.toHaveBeenCalled();
  });

  it.each([
    "https://evil.example/",
    "//evil.example",
    `/casos/${ID}/mais`,
    "javascript:alert(1)",
  ])("goes nowhere for %s", async (path) => {
    const { location, navigate } = await navigateOf();

    navigate(path);

    expect(location.assign).not.toHaveBeenCalled();
    expect(location.replace).not.toHaveBeenCalled();
  });
});

describe("the menus of the shell", () => {
  it.each([
    ["a page with a screen", { "data-tela": "inicio" }],
    ["a page without one", null],
  ])("close by Esc on %s", async (_name, attributes) => {
    const menu: Menu = {
      contains: () => false,
      open: true,
      querySelector: () => null,
    };
    const { listeners } = await load(attributes, [menu]);

    listeners.get("keydown")?.({ defaultPrevented: false, key: "Escape" });

    expect(menu.open).toBe(false);
  });
});
