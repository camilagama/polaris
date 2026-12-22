import { describe, expect, it, vi } from "vitest";
import {
  type Connection,
  type ConnectionMemory,
  createConnection,
  NoWorkerAnswerError,
} from "./connection";

const MARK = "0199c2d0-0000-7000-8000-000000000001";
const START = 1_000_000;
const TEN_MINUTES = 600_000;

const marked = (status = 200) =>
  new Response("", { headers: { "x-request-id": MARK }, status });

const healthy = () =>
  new Response(JSON.stringify({ status: "ok" }), {
    headers: { "content-type": "application/json", "x-request-id": MARK },
    status: 200,
  });

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

type Route = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response> | Response;

function fakeMemory(initial: string | null = null) {
  const store = { value: initial };
  const memory: ConnectionMemory = {
    read: () => store.value,
    remove: () => {
      store.value = null;
    },
    write: (value) => {
      store.value = value;
    },
  };
  return { memory, store };
}

function fakeEvents() {
  const target = new EventTarget();
  const page = new EventTarget();
  return {
    emit: (name: string) => target.dispatchEvent(new Event(name)),
    emitPage: (name: string) => page.dispatchEvent(new Event(name)),
    page: page as unknown as Parameters<Connection["attach"]>[1],
    target: target as unknown as Parameters<Connection["attach"]>[0],
  };
}

function setup(
  options: {
    browserOnline?: boolean;
    memory?: ConnectionMemory;
    visible?: boolean;
  } = {}
) {
  let now = START;
  let nextId = 0;
  const timers = new Map<number, { at: number; callback: () => void }>();
  const state = { visible: options.visible ?? true };
  const healthCalls: number[] = [];
  const routes: { health: Route; rpc: Route } = {
    health: healthy,
    rpc: () => marked(),
  };
  const fetchImpl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      if (input === "/health") {
        healthCalls.push(now);
        return await routes.health(input, init);
      }
      return await routes.rpc(input, init);
    }
  );
  const connection = createConnection({
    browserOnline: () => options.browserOnline ?? true,
    fetch: fetchImpl,
    isVisible: () => state.visible,
    ...(options.memory ? { memory: options.memory } : {}),
    now: () => now,
    schedule: (callback, delayMs) => {
      nextId += 1;
      const id = nextId;
      timers.set(id, { at: now + delayMs, callback });
      return () => {
        timers.delete(id);
      };
    },
  });
  const advance = async (ms: number) => {
    const target = now + ms;
    for (;;) {
      const [due] = [...timers.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
      if (!due) {
        break;
      }
      now = Math.max(now, due[1].at);
      timers.delete(due[0]);
      due[1].callback();
      // biome-ignore lint/performance/noAwaitInLoops: each timer runs in order, with its promises settled
      await flush();
    }
    now = target;
    await flush();
  };
  return { advance, connection, healthCalls, routes, state };
}

const remembered = (since: number, seen: number) =>
  JSON.stringify({ seen, since });

describe("o que a memória guarda ao ficar offline", () => {
  it("grava o aviso do navegador e renova só o último visto a cada sonda que falha", async () => {
    const { memory, store } = fakeMemory();
    const t = setup({ memory });
    const events = fakeEvents();
    t.connection.attach(events.target, events.page);
    t.routes.health = () => new Response("", { status: 503 });

    events.emit("offline");

    expect(JSON.parse(store.value ?? "null")).toEqual({
      seen: START,
      since: START,
    });

    await t.advance(2000);

    expect(JSON.parse(store.value ?? "null")).toEqual({
      seen: START + 2000,
      since: START,
    });
  });

  it("recarregar 59,999 s depois do último visto abre offline; 60 s ou mais, online", () => {
    const opened = (seenAgo: number) =>
      setup({
        memory: fakeMemory(remembered(START - 300_000, START - seenAgo)).memory,
      }).connection.isOnline();

    expect(opened(59_999)).toBe(false);
    expect(opened(60_000)).toBe(true);
    expect(opened(60_500)).toBe(true);
  });

  it.each([
    ["só com o último visto", JSON.stringify({ seen: START - 1000 })],
    ["só com o desde quando", JSON.stringify({ since: START - 1000 })],
  ])("memória %s não vale: abre online", (_label, value) => {
    const t = setup({ memory: fakeMemory(value).memory });

    expect(t.connection.isOnline()).toBe(true);
  });

  it("sem rede, a memória recente mantém o desde quando e a sonda lenta", async () => {
    const t = setup({
      browserOnline: false,
      memory: fakeMemory(remembered(START - 660_000, START - 10_000)).memory,
    });

    expect(t.connection.getSnapshot().since).toBe(START - 660_000);
    await t.advance(2000);
    expect(t.healthCalls).toHaveLength(0);
    await t.advance(58_000);
    expect(t.healthCalls).toEqual([START + 60_000]);
  });
});

describe("o intervalo das sondas", () => {
  it("o desde quando renova ao voltar a ficar offline depois de muito tempo online", async () => {
    const t = setup();
    const events = fakeEvents();
    t.connection.attach(events.target, events.page);
    await t.advance(TEN_MINUTES + 60_000);

    events.emit("offline");

    expect(t.connection.getSnapshot().since).toBe(START + TEN_MINUTES + 60_000);
    await t.advance(2000);
    expect(t.healthCalls).toEqual([START + TEN_MINUTES + 62_000]);
  });

  it("aos 10 min exatos offline a sonda já é a lenta de 60 s", async () => {
    const t = setup({ browserOnline: false, visible: false });
    const events = fakeEvents();
    t.connection.attach(events.target, events.page);
    await t.advance(TEN_MINUTES);
    t.state.visible = true;

    events.emit("offline");

    await t.advance(59_999);
    expect(t.healthCalls).toHaveLength(0);
    await t.advance(1);
    expect(t.healthCalls).toHaveLength(1);
  });

  it("um instante antes dos 10 min offline a sonda ainda é a rápida", async () => {
    const t = setup({ browserOnline: false, visible: false });
    const events = fakeEvents();
    t.connection.attach(events.target, events.page);
    await t.advance(TEN_MINUTES - 1);
    t.state.visible = true;

    events.emit("offline");

    await t.advance(2000);
    expect(t.healthCalls).toHaveLength(1);
  });
});

describe("a chamada que o próprio chamador abandonou", () => {
  it("com um Request de sinal abortado não vira dúvida nem sonda", async () => {
    const t = setup();
    const controller = new AbortController();
    const request = new Request("http://localhost/rpc/x", {
      signal: controller.signal,
    });
    controller.abort();
    t.routes.rpc = () => Promise.reject(controller.signal.reason);

    await expect(t.connection.fetch(request)).rejects.toBe(
      controller.signal.reason
    );
    await t.advance(0);

    expect(t.healthCalls).toHaveLength(0);
  });
});

describe("o disjuntor das leituras", () => {
  const callAndFail = async (t: ReturnType<typeof setup>, times: number) => {
    for (let i = 0; i < times; i += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: the window of the breaker counts the calls in order
      await t.connection.fetch("/rpc/x").catch(() => undefined);
    }
  };

  it("um 5xx sem a marca do Worker e sem cf-ray (um proxy) não conta como morte", async () => {
    const t = setup();
    t.routes.rpc = () => new Response("", { status: 502 });

    await expect(t.connection.fetch("/rpc/x")).rejects.toBeInstanceOf(
      NoWorkerAnswerError
    );
    await callAndFail(t, 14);

    expect(t.connection.isServerFailing()).toBe(false);
  });

  it("o mesmo 5xx com cf-ray (a plataforma matou o Worker) abre o disjuntor", async () => {
    const t = setup();
    t.routes.rpc = () =>
      new Response("", { headers: { "cf-ray": "abc-GRU" }, status: 502 });

    await callAndFail(t, 14);

    expect(t.connection.isServerFailing()).toBe(true);
  });
});

describe("a resposta que a plataforma matou", () => {
  it.each([
    [502, "BAD_GATEWAY"],
    [522, "INTERNAL_SERVER_ERROR"],
  ])(
    "um %i vira o erro oRPC completo, sem o texto da plataforma",
    async (status, code) => {
      const t = setup();
      t.routes.rpc = () =>
        new Response("<html>cloudflare</html>", {
          headers: { "cf-ray": "abc-GRU" },
          status,
        });

      const response = await t.connection.fetch("/rpc/x");

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({
        json: {
          code,
          data: { reason: "platform_cut" },
          defined: false,
          message: "platform_cut",
          status,
        },
      });
    }
  );
});
