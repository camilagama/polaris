// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { online: true };
  return {
    connection: {
      fetch: vi.fn(),
      isOnline: () => state.online,
      probeNow: () => fake.probeNow(),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    listeners,
    probeNow: vi.fn<() => Promise<"offline" | "online">>(),
    state,
  };
});

vi.mock("./connection", () => ({
  createConnection: () => fake.connection,
  timerSchedule: vi.fn(),
}));

vi.mock("./session-lookup", () => ({
  createSessionLookup: () => ({ forget: vi.fn(), read: vi.fn() }),
}));

const {
  addConnectionTry,
  lockInBrowser,
  tryConnectionNow,
  useConnectionReturn,
  workerAnswers,
} = await import("./browser-connection");

function setOnline(online: boolean) {
  fake.state.online = online;
  act(() => {
    for (const listener of [...fake.listeners]) {
      listener();
    }
  });
}

const navigatorLocks = Object.getOwnPropertyDescriptor(navigator, "locks");

function setLocks(value: unknown) {
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value,
  });
}

const removers: (() => void)[] = [];

function track(attempt: () => Promise<void>) {
  removers.push(addConnectionTry(attempt));
}

beforeEach(() => {
  fake.state.online = true;
  fake.probeNow.mockReset();
  fake.probeNow.mockResolvedValue("online");
});

afterEach(() => {
  cleanup();
  for (const remove of removers.splice(0)) {
    remove();
  }
  if (navigatorLocks) {
    Object.defineProperty(navigator, "locks", navigatorLocks);
  } else {
    Reflect.deleteProperty(navigator, "locks");
  }
});

describe("lockInBrowser", () => {
  it("sem navigator.locks roda a tarefa e devolve true", async () => {
    setLocks(undefined);
    const task = vi.fn(() => Promise.resolve());

    await expect(lockInBrowser("a", task)).resolves.toBe(true);

    expect(task).toHaveBeenCalledTimes(1);
  });

  it("com o lock livre pede ifAvailable, roda a tarefa e devolve true", async () => {
    const request = vi.fn(
      (
        _name: string,
        _options: unknown,
        callback: (lock: object | null) => Promise<boolean>
      ) => callback({})
    );
    setLocks({ request });
    const task = vi.fn(() => Promise.resolve());

    await expect(lockInBrowser("polaris-x", task)).resolves.toBe(true);

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "polaris-x",
      { ifAvailable: true },
      expect.any(Function)
    );
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("com o lock tomado por outra aba não roda a tarefa e devolve false", async () => {
    setLocks({
      request: (
        _name: string,
        _options: unknown,
        callback: (lock: object | null) => Promise<boolean>
      ) => callback(null),
    });
    const task = vi.fn(() => Promise.resolve());

    await expect(lockInBrowser("a", task)).resolves.toBe(false);

    expect(task).not.toHaveBeenCalled();
  });

  it("a tarefa que rejeita com o lock rejeita a chamada", async () => {
    setLocks({
      request: (
        _name: string,
        _options: unknown,
        callback: (lock: object | null) => Promise<boolean>
      ) => callback({}),
    });
    const task = vi.fn(() => Promise.reject(new Error("falhou")));

    await expect(lockInBrowser("a", task)).rejects.toThrow("falhou");

    expect(task).toHaveBeenCalledTimes(1);
  });
});

describe("useConnectionReturn", () => {
  it("quem começa online não dispara onReturn e devolve online", () => {
    const onReturn = vi.fn();

    const { result } = renderHook(() => useConnectionReturn(onReturn));

    expect(result.current).toBe(true);
    expect(onReturn).not.toHaveBeenCalled();
  });

  it("chama onReturn só na volta: 1 vez, 2 vezes, e não ao seguir offline", () => {
    const onReturn = vi.fn();
    const { result } = renderHook(() => useConnectionReturn(onReturn));

    setOnline(false);
    expect(result.current).toBe(false);
    expect(onReturn).toHaveBeenCalledTimes(0);

    setOnline(true);
    expect(result.current).toBe(true);
    expect(onReturn).toHaveBeenCalledTimes(1);

    setOnline(false);
    expect(onReturn).toHaveBeenCalledTimes(1);

    setOnline(true);
    expect(onReturn).toHaveBeenCalledTimes(2);

    setOnline(false);
    expect(onReturn).toHaveBeenCalledTimes(2);
  });

  it("quem começa offline e volta chama onReturn", () => {
    fake.state.online = false;
    const onReturn = vi.fn();
    const { result } = renderHook(() => useConnectionReturn(onReturn));

    expect(result.current).toBe(false);
    expect(onReturn).not.toHaveBeenCalled();

    setOnline(true);

    expect(result.current).toBe(true);
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  it("usa o onReturn mais recente quando a rede volta", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(
      ({ onReturn }) => useConnectionReturn(onReturn),
      { initialProps: { onReturn: first } }
    );

    setOnline(false);
    rerender({ onReturn: second });
    setOnline(true);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("tryConnectionNow", () => {
  it("faz o probeNow e roda cada tentativa registrada", async () => {
    const one = vi.fn(() => Promise.resolve());
    const two = vi.fn(() => Promise.resolve());
    track(one);
    track(two);

    await tryConnectionNow();

    expect(fake.probeNow).toHaveBeenCalledTimes(1);
    expect(one).toHaveBeenCalledTimes(1);
    expect(two).toHaveBeenCalledTimes(1);
  });

  it("uma tentativa que rejeita não impede o probeNow nem as outras, e a chamada não rejeita", async () => {
    const broken = vi.fn(() => Promise.reject(new Error("sem resposta")));
    const healthy = vi.fn(() => Promise.resolve());
    track(broken);
    track(healthy);

    await expect(tryConnectionNow()).resolves.toBeUndefined();

    expect(broken).toHaveBeenCalledTimes(1);
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(fake.probeNow).toHaveBeenCalledTimes(1);
  });

  it("um probeNow que rejeita não impede as tentativas e a chamada não rejeita", async () => {
    fake.probeNow.mockRejectedValue(new Error("sem resposta"));
    const attempt = vi.fn(() => Promise.resolve());
    track(attempt);

    await expect(tryConnectionNow()).resolves.toBeUndefined();

    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it("a função devolvida por addConnectionTry tira a tentativa", async () => {
    const attempt = vi.fn(() => Promise.resolve());
    const remove = addConnectionTry(attempt);
    removers.push(remove);

    await tryConnectionNow();
    expect(attempt).toHaveBeenCalledTimes(1);

    remove();
    await tryConnectionNow();

    expect(attempt).toHaveBeenCalledTimes(1);
    expect(fake.probeNow).toHaveBeenCalledTimes(2);
  });
});

describe("workerAnswers", () => {
  it("é true só quando o probe acha o Worker online", async () => {
    fake.probeNow.mockResolvedValueOnce("online");
    await expect(workerAnswers()).resolves.toBe(true);

    fake.probeNow.mockResolvedValueOnce("offline");
    await expect(workerAnswers()).resolves.toBe(false);
  });
});
