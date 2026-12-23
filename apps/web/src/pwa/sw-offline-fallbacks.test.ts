import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformWithEsbuild } from "vite";
import { describe, expect, it, vi } from "vitest";

const NOW = Date.parse("2026-10-28T15:00:00.000Z");
const origin = "https://app.example";
const build = { id: "bbb", precache: ["/", "/assets/index-BBB.js"] };

interface FakeResponse {
  body: string;
  headers: { get: () => string };
  status: number;
}

const typeOf = (path: string) =>
  path.endsWith(".js") ? "text/javascript" : "text/html";

const fileOf = (path: string): FakeResponse => ({
  body: `net:${path}`,
  headers: { get: () => typeOf(path) },
  status: 200,
});

/** Runs the compiled worker in a sandbox with a fake service worker scope. */
async function runWorker() {
  const source = readFileSync(new URL("./sw.ts", import.meta.url), "utf8");
  const { code } = await transformWithEsbuild(source, "sw.ts", {
    format: "iife",
    loader: "ts",
    target: "es2020",
  });
  const listeners: Record<string, (event: never) => void> = {};
  const stored = new Map<string, FakeResponse>();
  const network: { failPath?: string; online: boolean } = { online: true };
  const storage: { broken: boolean } = { broken: false };
  const pathOf = (request: { url: string } | string) =>
    new URL(typeof request === "string" ? request : request.url, origin)
      .pathname;
  const cache = {
    match: (request: { url: string } | string) =>
      storage.broken
        ? Promise.reject(new Error("storage"))
        : Promise.resolve(stored.get(pathOf(request))),
    put: (request: { url: string }, response: FakeResponse) => {
      stored.set(pathOf(request), response);
      return Promise.resolve();
    },
  };
  runInNewContext(`const POLARIS_BUILD=${JSON.stringify(build)};\n${code}`, {
    caches: {
      keys: () => Promise.resolve([]),
      match: cache.match,
      open: () => Promise.resolve(cache),
    },
    Date: { now: () => NOW },
    fetch: (request: { url: string }) => {
      const path = pathOf(request);
      return network.online && path !== network.failPath
        ? Promise.resolve(fileOf(path))
        : Promise.reject(new TypeError("offline"));
    },
    Request: class {
      url: string;
      constructor(url: string) {
        this.url = new URL(url, origin).toString();
      }
    },
    Response: class {
      static error() {
        return { body: "error" };
      }
      readonly body: string;
      constructor(body: string) {
        this.body = body;
      }
      text() {
        return Promise.resolve(this.body);
      }
    },
    self: {
      addEventListener: (type: string, listener: (event: never) => void) => {
        listeners[type] = listener;
      },
      location: { origin },
      registration: {},
    },
    URL,
  });
  const run = async (type: string, event: object) => {
    const pending: Promise<unknown>[] = [];
    let answer: Promise<unknown> | undefined;
    listeners[type]?.({
      ...event,
      respondWith: (response: Promise<unknown>) => {
        answer = response;
      },
      waitUntil: (work: Promise<unknown>) => pending.push(work),
    } as never);
    await Promise.all(pending);
    return await answer;
  };
  return { network, run, storage };
}

describe("the worker when something of its own is missing", () => {
  it("opens a sign-in page offline with the shell of / when its own copy was not fetched", async () => {
    const worker = await runWorker();
    worker.network.failPath = "/entrar";
    await worker.run("install", {});
    worker.network.online = false;

    const answer = await worker.run("fetch", {
      request: {
        method: "GET",
        mode: "navigate",
        url: `${origin}/entrar`,
      },
    });

    expect(answer).toMatchObject({ body: "net:/" });
  });

  it("still says which build it serves when its cache cannot be read", async () => {
    const worker = await runWorker();
    await worker.run("install", {});
    worker.storage.broken = true;
    const port = { postMessage: vi.fn() };

    await worker.run("message", {
      data: { type: "BUILD_INFO" },
      ports: [port],
    });

    expect(port.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ activatedAt: null, id: "bbb", seenAt: null })
    );
  });
});
