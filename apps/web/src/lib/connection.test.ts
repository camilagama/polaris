import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { describe, expect, it, vi } from "vitest";
import {
  type Connection,
  type ConnectionDependencies,
  type ConnectionMemory,
  classifyResponse,
  createConnection,
  jittered,
  NoWorkerAnswerError,
} from "./connection";
import {
  isPlatformCut,
  isTransientReadFailure,
  rpcErrorReason,
} from "./rpc-error";

const MARK = "0199c2d0-0000-7000-8000-000000000001";
const START = 1_000_000;

function reply(
  status: number,
  headers: Record<string, string> = {},
  body = ""
): Response {
  return new Response(body, { headers, status });
}

const marked = (status = 200, headers: Record<string, string> = {}) =>
  reply(status, { "x-request-id": MARK, ...headers });

const healthy = () =>
  reply(
    200,
    { "content-type": "application/json", "x-request-id": MARK },
    JSON.stringify({ status: "ok" })
  );

/** A call that never answers; it ends only when its signal aborts. */
function hang(signal?: AbortSignal | null): Promise<Response> {
  return new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });
}

async function flush() {
  for (let i = 0; i < 40; i += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each turn lets the next microtask run
    await Promise.resolve();
  }
}

type Route = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response> | Response;

interface Options {
  browserOnline?: boolean;
  lock?: ConnectionDependencies["lock"];
  memory?: ConnectionMemory;
  visible?: boolean;
}

/** A connection on a fake clock and a fake network: nothing real runs. */
function setup(options: Options = {}) {
  let now = START;
  let nextId = 0;
  const timers = new Map<number, { at: number; callback: () => void }>();
  const state = {
    browserOnline: options.browserOnline ?? true,
    visible: options.visible ?? true,
  };
  const marks: string[] = [];
  const healthCalls: { at: number; init: RequestInit | undefined }[] = [];
  const routes: { health: Route; rpc: Route } = {
    health: healthy,
    rpc: () => marked(),
  };
  const fetchImpl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      if (input === "/health") {
        healthCalls.push({ at: now, init });
        return await routes.health(input, init);
      }
      return await routes.rpc(input, init);
    }
  );
  const connection = createConnection({
    browserOnline: () => state.browserOnline,
    fetch: fetchImpl,
    isVisible: () => state.visible,
    ...(options.lock ? { lock: options.lock } : {}),
    mark: (name) => marks.push(name),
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
  const changes = vi.fn();
  connection.subscribe(changes);
  return {
    advance,
    changes,
    connection,
    fetchImpl,
    healthCalls,
    marks,
    now: () => now,
    routes,
    state,
  };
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

describe("classifyResponse", () => {
  it("takes the mark of the Worker (a UUID X-Request-Id) as proof, whatever the status", () => {
    for (const status of [200, 401, 403, 500]) {
      expect(classifyResponse(reply(status, { "x-request-id": MARK }))).toBe(
        "worker"
      );
    }
  });

  it("calls a 5xx with cf-ray and no mark a server that failed", () => {
    expect(classifyResponse(reply(502, { "cf-ray": "abc-GRU" }))).toBe(
      "server_failed"
    );
    expect(classifyResponse(reply(500, { "cf-ray": "abc-GRU" }))).toBe(
      "server_failed"
    );
  });

  it("calls a 401 or 403 with no mark an interception", () => {
    expect(classifyResponse(reply(401))).toBe("intercepted");
    expect(classifyResponse(reply(403))).toBe("intercepted");
  });

  it("leaves the rest unproven: the HTML 200 of a portal, a redirect, a 5xx with no cf-ray", () => {
    expect(
      classifyResponse(reply(200, { "content-type": "text/html" }, "<html>"))
    ).toBe("unproven");
    expect(classifyResponse(reply(302, { location: "http://portal/" }))).toBe(
      "unproven"
    );
    expect(classifyResponse(reply(503))).toBe("unproven");
  });

  it("does not take an X-Request-Id that is not a UUID", () => {
    expect(classifyResponse(reply(200, { "x-request-id": "abc123" }))).toBe(
      "unproven"
    );
    expect(classifyResponse(reply(200, { "x-request-id": `${MARK}x` }))).toBe(
      "unproven"
    );
    expect(classifyResponse(reply(403, { "x-request-id": "" }))).toBe(
      "intercepted"
    );
  });
});

describe("the fetch of the RPC client", () => {
  it("a marked response proves the connection: offline goes to online", async () => {
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true; // started offline; the network is there now
    expect(t.connection.isOnline()).toBe(false);

    const response = await t.connection.fetch("/rpc/x");

    expect(response.status).toBe(200);
    expect(t.connection.isOnline()).toBe(true);
    expect(t.changes).toHaveBeenCalledTimes(1);
    // the scheduled probe is gone: nothing was in doubt any more
    await t.advance(60_000);
    expect(t.healthCalls).toHaveLength(0);
  });

  it("the function returned by subscribe takes the listener out: it no longer hears changes", async () => {
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true;
    const gone = vi.fn();
    const stop = t.connection.subscribe(gone);
    stop();

    await t.connection.fetch("/rpc/x");

    expect(t.changes).toHaveBeenCalledTimes(1);
    expect(gone).not.toHaveBeenCalled();
  });

  it("an HTML 200 with no mark is thrown as no answer and starts exactly one probe", async () => {
    const t = setup();
    t.routes.rpc = () => reply(200, { "content-type": "text/html" }, "<html>");

    const call = t.connection.fetch("/rpc/x");
    await expect(call).rejects.toBeInstanceOf(NoWorkerAnswerError);
    await expect(call).rejects.toThrow("no_worker_answer_unproven");
    await flush();

    expect(t.healthCalls).toHaveLength(1);
    expect(t.connection.isOnline()).toBe(true); // the probe found the Worker fine
  });

  it("two bad answers while the probe is on its way still make one probe", async () => {
    const t = setup();
    t.routes.rpc = () => reply(200, {}, "<html>");
    t.routes.health = () => hang();

    await Promise.allSettled([
      t.connection.fetch("/rpc/a"),
      t.connection.fetch("/rpc/b"),
    ]);

    expect(t.healthCalls).toHaveLength(1);
  });

  it("a 401 or 403 with no mark is no answer, never a refusal", async () => {
    for (const status of [401, 403]) {
      const t = setup();
      t.routes.rpc = () => reply(status);
      // biome-ignore lint/performance/noAwaitInLoops: each status has its own connection
      await expect(t.connection.fetch("/rpc/x")).rejects.toThrow(
        "no_worker_answer_intercepted"
      );
    }
  });

  it("a 5xx with cf-ray and no mark is handed back and the connection stays online", async () => {
    const t = setup();
    t.routes.rpc = () => reply(502, { "cf-ray": "abc-GRU" });

    const response = await t.connection.fetch("/rpc/x");
    await flush();

    expect(response.status).toBe(502);
    expect(t.connection.isOnline()).toBe(true);
    expect(t.healthCalls).toHaveLength(0);
  });

  it("gives oRPC the RPC call the platform killed as its cut (platform_cut), and the Worker's own 503 as it came", async () => {
    const t = setup();
    const client = createORPCClient<{
      ping: (input: unknown) => Promise<unknown>;
    }>(
      new RPCLink({
        fetch: (request, init) => t.connection.fetch(request, init),
        url: "http://localhost/rpc",
      })
    );
    const failureOf = (call: Promise<unknown>) =>
      call.then(
        () => null,
        (error: unknown) => error
      );

    t.routes.rpc = () =>
      reply(
        503,
        { "cf-ray": "abc-GRU", "content-type": "text/html" },
        "<html><body>Worker exceeded resource limits</body></html>"
      );
    const cut = await failureOf(client.ping({}));
    expect(cut).toMatchObject({ code: "SERVICE_UNAVAILABLE", status: 503 });
    expect(isPlatformCut(cut)).toBe(true);

    t.routes.rpc = () =>
      reply(
        503,
        { "content-type": "application/json", "x-request-id": MARK },
        JSON.stringify({
          json: {
            code: "SERVICE_UNAVAILABLE",
            data: { reason: "server_busy" },
            defined: false,
            message: "Service unavailable",
            status: 503,
          },
        })
      );
    const busy = await failureOf(client.ping({}));
    expect(rpcErrorReason(busy)).toBe("server_busy");
    expect(isPlatformCut(busy)).toBe(false);
  });

  it("hands a call that is not RPC back as the platform answered it", async () => {
    const t = setup();
    t.routes.rpc = () => reply(503, { "cf-ray": "abc-GRU" }, "<html></html>");

    const response = await t.connection.fetch("/api/auth/get-session");

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("<html></html>");
  });

  it("an isolated network error with /health fine does not change the state", async () => {
    const t = setup();
    t.routes.rpc = () => Promise.reject(new TypeError("Failed to fetch"));

    await expect(t.connection.fetch("/rpc/x")).rejects.toBeInstanceOf(
      TypeError
    );
    await flush();

    expect(t.healthCalls).toHaveLength(1);
    expect(t.connection.isOnline()).toBe(true);
    expect(t.changes).not.toHaveBeenCalled();
  });

  it("a network error is not offline by itself: only the probe failing takes it there", async () => {
    const t = setup();
    t.routes.rpc = () => Promise.reject(new TypeError("Failed to fetch"));
    let failProbe: () => void = () => undefined;
    t.routes.health = () =>
      new Promise<Response>((_resolve, reject) => {
        failProbe = () => reject(new TypeError("Failed to fetch"));
      });

    await expect(t.connection.fetch("/rpc/x")).rejects.toBeInstanceOf(
      TypeError
    );
    await flush();
    expect(t.healthCalls).toHaveLength(1);
    expect(t.connection.isOnline()).toBe(true); // still waiting for the probe

    failProbe();
    await flush();
    expect(t.connection.isOnline()).toBe(false);
  });

  it("a call hanging for 4 s starts a probe, and the call goes on", async () => {
    const t = setup();
    let answer: (response: Response) => void = () => undefined;
    t.routes.rpc = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });

    const call = t.connection.fetch("/rpc/x");
    await t.advance(3999);
    expect(t.healthCalls).toHaveLength(0);
    await t.advance(1);
    expect(t.healthCalls).toHaveLength(1);

    answer(marked());
    expect((await call).status).toBe(200);
  });

  it("a call its caller gave up on says nothing about the network: no probe; a timeout abort does", async () => {
    const { advance, connection, healthCalls, routes } = setup();
    routes.rpc = (_input, init) => hang(init?.signal);
    const left = new AbortController();
    const call = connection.fetch("/rpc/a", { signal: left.signal });
    left.abort();
    await expect(call).rejects.toMatchObject({ name: "AbortError" });
    await advance(0);
    expect(healthCalls).toHaveLength(0);

    const timedOut = new AbortController();
    const slow = connection.fetch("/rpc/b", { signal: timedOut.signal });
    timedOut.abort(new DOMException("late", "TimeoutError"));
    await expect(slow).rejects.toMatchObject({ name: "TimeoutError" });
    await advance(0);
    expect(healthCalls).toHaveLength(1);
  });

  it("an answered call cancels its slow-call timer", async () => {
    const t = setup();
    await t.connection.fetch("/rpc/x");
    await t.advance(10_000);
    expect(t.healthCalls).toHaveLength(0);
  });

  it("hands the Retry-After of a marked 429 over once, in ms", async () => {
    const t = setup();
    t.routes.rpc = () => marked(429, { "retry-after": "7" });

    const response = await t.connection.fetch("/rpc/x");

    expect(response.status).toBe(429);
    expect(t.connection.takeRetryAfterMs()).toBe(7000);
    expect(t.connection.takeRetryAfterMs()).toBeNull();
  });

  it("holds a Retry-After to 5 min at most", async () => {
    const t = setup();
    t.routes.rpc = () => marked(429, { "retry-after": "86400" });
    await t.connection.fetch("/rpc/x");
    expect(t.connection.takeRetryAfterMs()).toBe(300_000);
  });

  it("ignores a Retry-After that is not a positive number", async () => {
    const t = setup();
    t.routes.rpc = () => marked(429, { "retry-after": "soon" });
    await t.connection.fetch("/rpc/x");
    expect(t.connection.takeRetryAfterMs()).toBeNull();
  });
});

describe("with no network in the browser", () => {
  it("no answer takes it online while navigator.onLine is false; the online event then probes and goes online", async () => {
    const { advance, connection, healthCalls, state } = setup({
      browserOnline: false,
    });
    const events = fakeEvents();
    connection.attach(events.target, events.page);
    await connection.fetch("/rpc/x");
    await advance(0);
    expect(connection.isOnline()).toBe(false);
    state.browserOnline = true;
    const before = healthCalls.length;
    events.emit("online");
    await advance(0);
    expect(healthCalls.length).toBe(before + 1);
    expect(connection.isOnline()).toBe(true);
  });
});

describe("the probe", () => {
  it("is online only for 200, JSON, {status:ok} and the mark, and asks /health as agreed", async () => {
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true; // started offline; the network is there now
    t.routes.health = healthy;

    expect(await t.connection.probeNow()).toBe("online");

    expect(t.fetchImpl).toHaveBeenCalledWith(
      "/health",
      expect.objectContaining({
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: expect.any(AbortSignal),
      })
    );
  });

  const bad: [string, () => Response][] = [
    ["a status other than 200", () => reply(503, { "x-request-id": MARK })],
    [
      "no mark",
      () =>
        reply(
          200,
          { "content-type": "application/json" },
          JSON.stringify({ status: "ok" })
        ),
    ],
    [
      "a mark that is not a UUID",
      () =>
        reply(
          200,
          { "content-type": "application/json", "x-request-id": "nope" },
          JSON.stringify({ status: "ok" })
        ),
    ],
    [
      "a content type that is not JSON",
      () =>
        reply(
          200,
          { "content-type": "text/html", "x-request-id": MARK },
          JSON.stringify({ status: "ok" })
        ),
    ],
    [
      "a body that is not {status:ok}",
      () =>
        reply(
          200,
          { "content-type": "application/json", "x-request-id": MARK },
          JSON.stringify({ status: "degraded" })
        ),
    ],
    [
      "a body that is not JSON",
      () =>
        reply(
          200,
          { "content-type": "application/json", "x-request-id": MARK },
          "<html>"
        ),
    ],
  ];

  for (const [name, response] of bad) {
    it(`is offline with ${name}`, async () => {
      const t = setup();
      t.routes.health = response;

      expect(await t.connection.probeNow()).toBe("offline");
    });
  }

  it("a response of the runtime with no mark (cf-ray, a Worker killed for CPU) is not offline and not a timeout", async () => {
    const t = setup();
    t.routes.health = () => reply(503, { "cf-ray": "abc-GRU" }, "Error 1102");
    expect(await t.connection.probeNow()).toBe("online");
    expect(t.connection.isOnline()).toBe(true);
    expect(t.changes).not.toHaveBeenCalled();
  });

  it("a response of the runtime between two timeouts starts the count again", async () => {
    const t = setup();
    t.routes.health = (_input, init) => hang(init?.signal);
    const first = t.connection.probeNow();
    await t.advance(4000);
    await first; // one timeout

    t.routes.health = () => reply(503, { "cf-ray": "abc-GRU" });
    await t.advance(2000); // the second look is killed by the runtime: it does not count as the second timeout
    expect(t.connection.isOnline()).toBe(true);

    t.routes.health = (_input, init) => hang(init?.signal);
    const third = t.connection.probeNow();
    await t.advance(4000);
    await third;
    expect(t.connection.isOnline()).toBe(true); // one timeout again, not two
  });

  it("a response of the runtime from an offline tab proves the way: it goes online", async () => {
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true;
    t.routes.health = () => reply(500, { "cf-ray": "abc-GRU" });
    expect(await t.connection.probeNow()).toBe("online");
  });

  it("is offline when /health cannot be fetched", async () => {
    const t = setup();
    t.routes.health = () => Promise.reject(new TypeError("Failed to fetch"));
    expect(await t.connection.probeNow()).toBe("offline");
  });

  it("does not take one timeout for offline, and two in a row do", async () => {
    const t = setup();
    t.routes.health = (_input, init) => hang(init?.signal);

    const first = t.connection.probeNow();
    await t.advance(4000);
    expect(await first).toBe("online");
    expect(t.healthCalls).toHaveLength(1);

    // the second look comes 2 s later, and times out too
    await t.advance(2000);
    expect(t.healthCalls).toHaveLength(2);
    expect(t.connection.isOnline()).toBe(true);
    await t.advance(4000);
    expect(t.connection.isOnline()).toBe(false);
  });

  it("a probe that answers between two timeouts starts the count again", async () => {
    const t = setup();
    t.routes.health = (_input, init) => hang(init?.signal);
    const first = t.connection.probeNow();
    await t.advance(4000);
    await first;

    t.routes.health = healthy;
    await t.advance(2000); // the second look finds the Worker
    expect(t.connection.isOnline()).toBe(true);

    t.routes.health = (_input, init) => hang(init?.signal);
    const third = t.connection.probeNow();
    await t.advance(4000);
    await third;
    expect(t.connection.isOnline()).toBe(true); // one timeout again, not two
  });

  it("a timeout while already offline stays offline", async () => {
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true; // started offline; the network is there now
    t.routes.health = (_input, init) => hang(init?.signal);
    const result = t.connection.probeNow();
    await t.advance(4000);
    expect(await result).toBe("offline");
  });
});

describe("when it looks while offline", () => {
  it("looks at 2, 4, 8, 8, 8... s, and at most 9 times in the first minute", async () => {
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true; // started offline; the network is there now
    t.routes.health = () => reply(503);

    await t.advance(60_000);

    const times = t.healthCalls.map((call) => call.at - START);
    expect(times.slice(0, 6)).toEqual([
      2000, 6000, 14_000, 22_000, 30_000, 38_000,
    ]);
    expect(times.length).toBeLessThanOrEqual(9);
    expect(times.length).toBe(8);
  });

  it("slows to every 60 s after 10 minutes offline", async () => {
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true; // started offline; the network is there now
    t.routes.health = () => reply(503);

    await t.advance(10 * 60_000 + 30_000);
    const before = t.healthCalls.length;
    await t.advance(5 * 60_000);

    const later = t.healthCalls.slice(before).map((call) => call.at);
    expect(later.length).toBeGreaterThanOrEqual(4);
    const gaps = later.slice(1).map((at, index) => at - (later[index] ?? 0));
    expect(gaps).toEqual(gaps.map(() => 60_000));
  });

  it("never looks while online with nothing in doubt", async () => {
    const t = setup();
    await t.advance(10 * 60_000);
    expect(t.healthCalls).toHaveLength(0);
  });

  it("starts the steps again at 2 s each time it goes offline", async () => {
    const t = setup();
    t.routes.health = () => reply(503);
    await t.connection.probeNow(); // offline now; next look in 2 s
    await t.advance(2000);
    expect(t.healthCalls).toHaveLength(2);

    t.routes.health = healthy;
    await t.advance(4000);
    expect(t.connection.isOnline()).toBe(true);

    t.routes.health = () => reply(503);
    const at = t.healthCalls.length;
    await t.connection.probeNow();
    await t.advance(2000);
    expect(t.healthCalls.length).toBe(at + 2);
  });

  it("does not look with the page hidden, and looks at once when it comes back", async () => {
    const events = fakeEvents();
    const t = setup({ browserOnline: false, visible: false });
    t.state.browserOnline = true; // started offline; the network is there now
    t.connection.attach(events.target, events.page);
    t.routes.health = () => reply(503);

    await t.advance(10 * 60_000);
    expect(t.healthCalls).toHaveLength(0);

    t.state.visible = true;
    events.emitPage("visibilitychange");
    await t.advance(0);
    expect(t.healthCalls).toHaveLength(1);
  });

  it("stops a look that was waiting when the page is hidden", async () => {
    const events = fakeEvents();
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true; // started offline; the network is there now
    t.connection.attach(events.target, events.page);

    await t.advance(1000);
    t.state.visible = false;
    events.emitPage("visibilitychange");
    await t.advance(60_000);

    expect(t.healthCalls).toHaveLength(0);
  });
});

describe("the signals of the browser", () => {
  it("'offline' makes it offline at once, with no probe", () => {
    const events = fakeEvents();
    const t = setup();
    t.connection.attach(events.target, events.page);

    events.emit("offline");

    expect(t.connection.isOnline()).toBe(false);
    expect(t.healthCalls).toHaveLength(0);
    expect(t.changes).toHaveBeenCalledTimes(1);
  });

  for (const name of ["online", "pageshow"]) {
    it(`'${name}' while offline probes at once`, async () => {
      const events = fakeEvents();
      const t = setup({ browserOnline: false });
      t.state.browserOnline = true; // started offline; the network is there now
      t.connection.attach(events.target, events.page);

      events.emit(name);
      await t.advance(0);

      expect(t.healthCalls).toHaveLength(1);
      expect(t.healthCalls[0]?.at).toBe(START);
      expect(t.connection.isOnline()).toBe(true);
    });

    it(`'${name}' while online does nothing`, async () => {
      const events = fakeEvents();
      const t = setup();
      t.connection.attach(events.target, events.page);

      events.emit(name);
      await t.advance(60_000);

      expect(t.healthCalls).toHaveLength(0);
    });
  }

  it("stops listening and looking once detached", async () => {
    const events = fakeEvents();
    const t = setup({ browserOnline: false });
    t.state.browserOnline = true; // started offline; the network is there now
    const detach = t.connection.attach(events.target, events.page);

    detach();
    events.emit("online");
    await t.advance(60_000);

    expect(t.healthCalls).toHaveLength(0);
  });
});

describe("what a reloaded page remembers", () => {
  const remembered = (since: number, seen: number) =>
    JSON.stringify({ seen, since });

  it("opens offline and probes at once when offline was seen 30 s ago", async () => {
    const { memory } = fakeMemory(remembered(START - 120_000, START - 30_000));
    const t = setup({ memory });

    expect(t.connection.isOnline()).toBe(false);
    expect(t.connection.getSnapshot().since).toBe(START - 120_000);
    await t.advance(0);
    expect(t.healthCalls).toHaveLength(1);
    expect(t.healthCalls[0]?.at).toBe(START);
    expect(t.connection.isOnline()).toBe(true); // the probe found the Worker
  });

  it("opens online when offline was seen 90 s ago, and forgets it", async () => {
    const { memory, store } = fakeMemory(
      remembered(START - 300_000, START - 90_000)
    );
    const t = setup({ memory });

    expect(t.connection.isOnline()).toBe(true);
    await t.advance(60_000);
    expect(t.healthCalls).toHaveLength(0);
    expect(store.value).toBeNull();
  });

  it("opens online with nothing remembered, or with garbage in the memory", () => {
    expect(setup({ memory: fakeMemory().memory }).connection.isOnline()).toBe(
      true
    );
    expect(
      setup({ memory: fakeMemory("{nope").memory }).connection.isOnline()
    ).toBe(true);
    expect(
      setup({
        memory: fakeMemory('{"since":"a"}').memory,
      }).connection.isOnline()
    ).toBe(true);
  });

  it("opens offline when the browser says there is no network, and remembers it", () => {
    const { memory, store } = fakeMemory();
    const t = setup({ browserOnline: false, memory });
    t.state.browserOnline = true; // started offline; the network is there now

    expect(t.connection.isOnline()).toBe(false);
    expect(JSON.parse(store.value ?? "null")).toEqual({
      seen: START,
      since: START,
    });
  });

  it("with no network, an old memory (a tab that slept) starts this cut now, at the fast probe", async () => {
    const { memory } = fakeMemory(
      remembered(START - 3_600_000, START - 600_000)
    );
    const t = setup({ browserOnline: false, memory });

    expect(t.connection.getSnapshot().since).toBe(START);
    await t.advance(2000);
    expect(t.healthCalls.map((call) => call.at)).toEqual([START + 2000]);
  });

  it("forgets the memory when the Worker answers", async () => {
    const { memory, store } = fakeMemory();
    const t = setup({ browserOnline: false, memory });
    t.state.browserOnline = true; // started offline; the network is there now
    expect(store.value).not.toBeNull();

    await t.connection.fetch("/rpc/x");

    expect(store.value).toBeNull();
  });
});

describe("the lock between tabs", () => {
  it("sends no probe when another tab holds the lock, and looks again later", async () => {
    const lock = vi.fn(async () => false);
    const t = setup({ browserOnline: false, lock });
    t.state.browserOnline = true; // started offline; the network is there now

    await t.advance(2000);
    expect(lock).toHaveBeenCalledTimes(1);
    expect(lock).toHaveBeenCalledWith(
      "polaris-connection-probe",
      expect.any(Function)
    );
    expect(t.healthCalls).toHaveLength(0);

    await t.advance(4000); // the next step
    expect(lock).toHaveBeenCalledTimes(2);
    expect(t.healthCalls).toHaveLength(0);
    expect(t.connection.isOnline()).toBe(false);
  });

  it("probes when the lock is free", async () => {
    const lock = vi.fn(async (_name: string, task: () => Promise<void>) => {
      await task();
      return true;
    });
    const t = setup({ browserOnline: false, lock });
    t.state.browserOnline = true; // started offline; the network is there now

    await t.advance(2000);

    expect(t.healthCalls).toHaveLength(1);
    expect(t.connection.isOnline()).toBe(true);
  });
});

describe("jittered", () => {
  it("stays between 80% and 120% of the delay", () => {
    expect(jittered(1000, () => 0)).toBe(800);
    expect(jittered(1000, () => 1)).toBe(1200);
    expect(jittered(1000, () => 0.5)).toBe(1000);
    for (let i = 0; i <= 100; i += 1) {
      const value = jittered(10_000, () => i / 100);
      expect(value).toBeGreaterThanOrEqual(8000);
      expect(value).toBeLessThanOrEqual(12_000);
    }
  });
});

describe("timeline marks", () => {
  it("marks each probe and each change of state", async () => {
    const t = setup();
    t.routes.health = () => reply(503);
    await t.connection.probeNow();
    expect(t.marks).toEqual([
      "connection:probe:start",
      "connection:probe:fail",
      "connection:state:offline",
    ]);

    t.marks.length = 0;
    t.routes.health = healthy;
    await t.connection.probeNow();
    expect(t.marks).toEqual([
      "connection:probe:start",
      "connection:probe:ok",
      "connection:state:online",
    ]);
  });

  it("marks a probe that stays on the same state without a state mark", async () => {
    const t = setup();
    await t.connection.probeNow();
    expect(t.marks).toEqual(["connection:probe:start", "connection:probe:ok"]);
  });
});

describe("the breaker and the Worker's own transient 5xx", () => {
  const rpcError = (status: number, code: string, reason?: string): Response =>
    reply(
      status,
      { "content-type": "application/json", "x-request-id": MARK },
      JSON.stringify({
        json: {
          code,
          data: reason === undefined ? {} : { reason },
          defined: false,
          message: code,
          status,
        },
      })
    );

  const failures: [string, () => Response][] = [
    ["a 503 with no reason", () => rpcError(503, "SERVICE_UNAVAILABLE")],
    [
      "a 503 server_busy",
      () => rpcError(503, "SERVICE_UNAVAILABLE", "server_busy"),
    ],
    ["a 500 with no reason", () => rpcError(500, "INTERNAL_SERVER_ERROR")],
    ["a 5xx with a body that is no JSON", () => marked(502)],
  ];
  const answers: [string, () => Response][] = [
    ["a 429", () => rpcError(429, "TOO_MANY_REQUESTS", "rate_limited")],
    ["a 403", () => rpcError(403, "FORBIDDEN", "no_membership")],
    ["a 400", () => rpcError(400, "BAD_REQUEST")],
    [
      "a 503 with another reason",
      () => rpcError(503, "SERVICE_UNAVAILABLE", "billing_not_configured"),
    ],
    [
      "a 500 with a reason of its own",
      () => rpcError(500, "INTERNAL_SERVER_ERROR", "x"),
    ],
    ["a 200", () => marked()],
  ];

  async function callTimes(
    t: ReturnType<typeof setup>,
    make: () => Response,
    died: number,
    total = 20
  ) {
    for (let i = 0; i < total; i += 1) {
      t.routes.rpc = i < died ? make : () => marked();
      // biome-ignore lint/performance/noAwaitInLoops: the window of 20 counts the calls in order
      await t.connection.fetch("/rpc/product/list");
    }
  }

  it.each(failures)(
    "%s counts: 11 of 20 open the breaker and the retries stop for 15 s",
    async (_name, make) => {
      const t = setup();

      await callTimes(t, make, 10);
      expect(t.connection.isServerFailing()).toBe(false);
      expect(t.connection.mayRetryRead()).toBe(true);

      const u = setup();
      await callTimes(u, make, 11);
      expect(u.connection.isServerFailing()).toBe(true);
      expect(u.connection.mayRetryRead()).toBe(false);
      await u.advance(14_999);
      expect(u.connection.mayRetryRead()).toBe(false);
      await u.advance(1);
      expect(u.connection.isServerFailing()).toBe(false);
      expect(u.connection.mayRetryRead()).toBe(true);
    }
  );

  it.each(answers)(
    "%s does not count: 20 of 20 leave the breaker closed",
    async (_name, make) => {
      const t = setup();

      await callTimes(t, make, 20);

      expect(t.connection.isServerFailing()).toBe(false);
      expect(t.connection.mayRetryRead()).toBe(true);
    }
  );

  it("counts the same calls as isTransientReadFailure, whatever the status and the reason", async () => {
    const shapes: [number, string, string | undefined][] = [
      [503, "SERVICE_UNAVAILABLE", undefined],
      [503, "SERVICE_UNAVAILABLE", "server_busy"],
      [503, "SERVICE_UNAVAILABLE", "billing_not_configured"],
      [500, "INTERNAL_SERVER_ERROR", undefined],
      [500, "INTERNAL_SERVER_ERROR", "server_busy"],
      [502, "BAD_GATEWAY", undefined],
      [429, "TOO_MANY_REQUESTS", undefined],
      [403, "FORBIDDEN", undefined],
      [400, "BAD_REQUEST", undefined],
      [503, "INTERNAL_SERVER_ERROR", "server_busy"],
      [500, "SERVICE_UNAVAILABLE", "server_busy"],
    ];
    for (const [status, code, reason] of shapes) {
      const t = setup();
      // biome-ignore lint/performance/noAwaitInLoops: one connection per shape
      await callTimes(t, () => rpcError(status, code, reason), 11);
      expect(
        t.connection.isServerFailing(),
        `${status} ${code} ${reason}`
      ).toBe(
        isTransientReadFailure({
          code,
          data: reason === undefined ? {} : { reason },
          status,
        })
      );
    }
  });

  it("hands the 5xx back with its body still readable after the breaker read it", async () => {
    const t = setup();
    t.routes.rpc = () => rpcError(503, "SERVICE_UNAVAILABLE", "server_busy");

    const response = await t.connection.fetch("/rpc/product/list");

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      json: { data: { reason: "server_busy" } },
    });
  });

  it("a 5xx of the Worker that is not RPC does not count", async () => {
    const t = setup();
    t.routes.rpc = () => rpcError(503, "SERVICE_UNAVAILABLE");

    for (let i = 0; i < 20; i += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: the window of 20 counts the calls in order
      await t.connection.fetch("/api/auth/get-session");
    }

    expect(t.connection.isServerFailing()).toBe(false);
  });
});

describe("what a Retry-After holds back", () => {
  it.each([
    ["a 200 of the Worker", () => marked(200, { "retry-after": "7" })],
    ["a 503 of the Worker", () => marked(503, { "retry-after": "7" })],
    ["a 429 with no mark", () => reply(429, { "retry-after": "7" })],
    [
      "a 502 of the platform",
      () => reply(502, { "cf-ray": "abc-GRU", "retry-after": "7" }),
    ],
  ])(
    "%s with a Retry-After hands none over and holds no read: only a Worker's 429 does",
    async (_name, make) => {
      const t = setup();
      t.routes.rpc = () => make();
      await t.connection.fetch("/rpc/x").catch(() => undefined);
      expect(t.connection.takeRetryAfterMs()).toBeNull();

      const before = t.fetchImpl.mock.calls.length;
      t.routes.rpc = () => marked();
      const read = t.connection.fetch("/rpc/product/list");
      await t.advance(0);
      expect(t.fetchImpl.mock.calls.length).toBe(before + 1);
      await read;
    }
  );

  it("holds the next read of the tab for the Retry-After of a Worker's 429, and no longer", async () => {
    const t = setup();
    t.routes.rpc = () => marked(429, { "retry-after": "7" });
    await t.connection.fetch("/rpc/x");
    const before = t.fetchImpl.mock.calls.length;
    t.routes.rpc = () => marked();

    const read = t.connection.fetch("/rpc/product/list");
    await t.advance(6999);
    expect(t.fetchImpl.mock.calls.length).toBe(before);
    await t.advance(1);
    await read;
    expect(t.fetchImpl.mock.calls.length).toBe(before + 1);
  });

  it("takes a Retry-After of 0 as no Retry-After: nothing handed over", async () => {
    const t = setup();
    t.routes.rpc = () => marked(429, { "retry-after": "0" });
    await t.connection.fetch("/rpc/x");
    expect(t.connection.takeRetryAfterMs()).toBeNull();
  });
});

describe("a call that fails while the tab is already offline", () => {
  it("asks no probe of its own: the schedule of the offline tab already looks", async () => {
    const t = setup();
    t.routes.rpc = () => Promise.reject(new TypeError("Failed to fetch"));
    t.routes.health = () => Promise.reject(new TypeError("Failed to fetch"));
    await expect(t.connection.fetch("/rpc/x")).rejects.toBeInstanceOf(
      TypeError
    );
    await flush();
    expect(t.connection.isOnline()).toBe(false);
    const probes = t.healthCalls.length;

    await expect(t.connection.fetch("/rpc/y")).rejects.toBeInstanceOf(
      TypeError
    );
    await flush();
    expect(t.healthCalls).toHaveLength(probes);

    await t.advance(2000);
    expect(t.healthCalls).toHaveLength(probes + 1);
  });
});
