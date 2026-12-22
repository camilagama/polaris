// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MEMORY_KEY = "polaris.connection.offline-since";
const NOW = Date.UTC(2026, 5, 10, 15, 0, 0);
const WORKER_MARK = "0b9d3f64-7c1e-4a52-9d0a-3f6a2c1e8b77";

const onLineDescriptor = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  "onLine"
);
const visibilityDescriptor = Object.getOwnPropertyDescriptor(
  Document.prototype,
  "visibilityState"
);

function setNavigatorOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, value });
}

function setVisibility(value: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value,
  });
}

function workerResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: {
      "content-type": "application/json",
      "x-request-id": WORKER_MARK,
    },
    status: 200,
  });
}

async function loadModule() {
  vi.resetModules();
  return await import("./browser-connection");
}

const fetchSpy = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  sessionStorage.clear();
  setNavigatorOnline(true);
  setVisibility("visible");
  fetchSpy.mockReset();
  fetchSpy.mockImplementation(() =>
    Promise.resolve(workerResponse({ status: "ok" }))
  );
  vi.stubGlobal("fetch", fetchSpy);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  if (onLineDescriptor) {
    Reflect.deleteProperty(navigator, "onLine");
  }
  if (visibilityDescriptor) {
    Reflect.deleteProperty(document, "visibilityState");
  }
});

describe("browserConnection: what the tab tells the connection", () => {
  it("starts online when the browser says there is a network, and offline when it says there is none", async () => {
    const online = await loadModule();
    expect(online.browserConnection.isOnline()).toBe(true);

    setNavigatorOnline(false);
    const offline = await loadModule();
    expect(offline.browserConnection.isOnline()).toBe(false);
  });

  it("reads the clock when the connection is created", async () => {
    const { browserConnection } = await loadModule();
    expect(browserConnection.getSnapshot().since).toBe(NOW);
  });

  it("passes the init of the call (method, body) to the real fetch", async () => {
    const { browserConnection } = await loadModule();
    await browserConnection.fetch("/api/other", {
      body: "payload",
      method: "POST",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [input, init] = fetchSpy.mock.calls[0] ?? [];
    expect(input).toBe("/api/other");
    expect(init).toMatchObject({ body: "payload", method: "POST" });
  });
});

describe("browserConnection: the offline memory of the tab", () => {
  it("writes when it went offline to sessionStorage", async () => {
    setNavigatorOnline(false);
    await loadModule();
    const stored = JSON.parse(sessionStorage.getItem(MEMORY_KEY) ?? "null");
    expect(stored).toEqual({ seen: NOW, since: NOW });
  });

  it("opens a reloaded page offline when it was seen offline a moment ago", async () => {
    sessionStorage.setItem(
      MEMORY_KEY,
      JSON.stringify({ seen: NOW - 5000, since: NOW - 20_000 })
    );
    const { browserConnection } = await loadModule();
    expect(browserConnection.isOnline()).toBe(false);
    expect(browserConnection.getSnapshot().since).toBe(NOW - 20_000);
  });

  it("forgets an old memory on a page that starts online", async () => {
    sessionStorage.setItem(
      MEMORY_KEY,
      JSON.stringify({ seen: NOW - 10 * 60_000, since: NOW - 20 * 60_000 })
    );
    const { browserConnection } = await loadModule();
    expect(browserConnection.isOnline()).toBe(true);
    expect(sessionStorage.getItem(MEMORY_KEY)).toBeNull();
  });
});

describe("browserConnection: probing only a visible page", () => {
  it("probes /health while offline with the page visible", async () => {
    setNavigatorOnline(false);
    await loadModule();
    await vi.advanceTimersByTimeAsync(2500);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/health");
  });

  it("does not probe while offline with the page hidden", async () => {
    setNavigatorOnline(false);
    setVisibility("hidden");
    await loadModule();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("browserSessionLookup: the 10 s of memory", () => {
  it("reuses the answer inside 10 s and asks again after it", async () => {
    fetchSpy.mockImplementation(() =>
      Promise.resolve(
        workerResponse({ user: { email: "a@b.c", id: "u1", name: "Ana" } })
      )
    );
    const { browserSessionLookup } = await loadModule();

    await browserSessionLookup.read();
    vi.setSystemTime(NOW + 5000);
    await browserSessionLookup.read();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    vi.setSystemTime(NOW + 11_000);
    await browserSessionLookup.read();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});

describe("useConnectionOnline: markup rendered on the server snapshot", () => {
  it("renders the current state of the connection, not a fixed offline", async () => {
    const { useConnectionOnline } = await loadModule();
    function State() {
      return createElement("p", null, String(useConnectionOnline()));
    }
    expect(renderToString(createElement(State))).toContain("true");
  });
});
