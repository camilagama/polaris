// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LogoutWorkspace } from "../offline/logout-guard";
import type { QueueCounts } from "./closure-model";
import { useDeviceQueue } from "./use-device-queue";

const STORE_A = "0199c2d0-0000-7000-8000-00000000a001";
const STORE_B = "0199c2d0-0000-7000-8000-00000000b002";

interface FakeRuntime {
  logoutWorkspaces: ReturnType<typeof vi.fn>;
}

interface FakeSnapshot {
  counts: QueueCounts;
  phase: string;
}

const device = vi.hoisted(() => ({
  anyOutboxOnDisk: vi.fn(),
  state: {
    runtime: null as unknown,
    snapshot: null as unknown,
  },
}));

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => device.state.runtime,
  useRuntimeSnapshot: () => device.state.snapshot,
}));
vi.mock("../offline/outbox/outbox-on-disk", () => ({
  anyOutboxOnDisk: device.anyOutboxOnDisk,
}));

const ZEROS: QueueCounts = { pending: 0, rejected: 0, sending: 0 };

function workspace(label: string, counts: QueueCounts): LogoutWorkspace {
  return {
    label,
    outbox: {
      snapshot: () =>
        Promise.resolve({ ...counts, blockedBy: null, commands: [] }),
    } as unknown as LogoutWorkspace["outbox"],
    purge: () => Promise.reject(new Error("never purged here")),
    release: () => undefined,
    trySync: () => Promise.reject(new Error("never sent here")),
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setDevice(
  runtime: FakeRuntime | null,
  snapshot: FakeSnapshot | null
): void {
  device.state.runtime = runtime;
  device.state.snapshot = snapshot;
}

function runtimeReading(...reads: Promise<LogoutWorkspace[]>[]): FakeRuntime {
  const logoutWorkspaces = vi.fn();
  for (const read of reads) {
    logoutWorkspaces.mockReturnValueOnce(read);
  }
  return { logoutWorkspaces };
}

const drain = () => new Promise<void>((done) => setTimeout(done, 0));

function snapshotOf(phase: string, counts: QueueCounts = ZEROS): FakeSnapshot {
  return { counts, phase };
}

afterEach(cleanup);

beforeEach(() => {
  device.anyOutboxOnDisk.mockReset();
  device.anyOutboxOnDisk.mockResolvedValue(false);
  setDevice(null, null);
});

describe("useDeviceQueue", () => {
  it("sem runtime, ou com runtime e sem retrato, o aparelho não tem fila: zeros contados, nunca desconhecida", () => {
    const { result, rerender } = renderHook(() =>
      useDeviceQueue(STORE_A, true)
    );
    expect(result.current).toEqual({ counts: ZEROS, kind: "counted" });

    const runtime = runtimeReading();
    setDevice(runtime, null);
    rerender();
    expect(result.current).toEqual({ counts: ZEROS, kind: "counted" });
    expect(runtime.logoutWorkspaces).not.toHaveBeenCalled();
  });

  it("com o runtime iniciando a fila é desconhecida, e o disco não é lido", () => {
    const runtime = runtimeReading();
    setDevice(runtime, snapshotOf("starting"));
    const { result } = renderHook(() => useDeviceQueue(STORE_A, true));
    expect(result.current).toEqual({ kind: "unknown" });
    expect(runtime.logoutWorkspaces).not.toHaveBeenCalled();
  });

  it("com o runtime pronto vale a contagem viva do retrato, não a do disco", () => {
    const runtime = runtimeReading();
    const counts = { pending: 2, rejected: 1, sending: 0 };
    setDevice(runtime, snapshotOf("ready", counts));
    const { result } = renderHook(() => useDeviceQueue(STORE_A, true));
    expect(result.current).toEqual({ counts, kind: "counted" });
    expect(runtime.logoutWorkspaces).not.toHaveBeenCalled();
  });

  it("fora de ready o disco é lido com o diálogo aberto: desconhecida enquanto lê e depois a contagem da loja", async () => {
    const read = deferred<LogoutWorkspace[]>();
    setDevice(runtimeReading(read.promise), snapshotOf("off"));
    const { result } = renderHook(() => useDeviceQueue(STORE_A, true));
    expect(result.current).toEqual({ kind: "unknown" });

    await act(async () => {
      read.resolve([
        workspace(STORE_A, { pending: 3, rejected: 0, sending: 0 }),
      ]);
      await read.promise;
    });
    await waitFor(() =>
      expect(result.current).toEqual({
        counts: { pending: 3, rejected: 0, sending: 0 },
        kind: "counted",
      })
    );
  });

  it("sem nenhum workspace e com fila no disco, a leitura é ilegível, nunca vazia", async () => {
    device.anyOutboxOnDisk.mockResolvedValue(true);
    setDevice(runtimeReading(Promise.resolve([])), snapshotOf("unavailable"));
    const { result } = renderHook(() => useDeviceQueue(STORE_A, true));
    await waitFor(() => expect(result.current).toEqual({ kind: "unreadable" }));
  });

  it("sem nenhum workspace e sem fila no disco, o aparelho não guarda nada", async () => {
    device.anyOutboxOnDisk.mockResolvedValue(false);
    setDevice(runtimeReading(Promise.resolve([])), snapshotOf("unavailable"));
    const { result } = renderHook(() => useDeviceQueue(STORE_A, true));
    await waitFor(() =>
      expect(result.current).toEqual({ counts: ZEROS, kind: "counted" })
    );
  });

  it("uma leitura do disco que falha é fila ilegível, nunca fila vazia", async () => {
    setDevice(
      runtimeReading(Promise.reject(new Error("indexeddb fechado"))),
      snapshotOf("off")
    );
    const { result } = renderHook(() => useDeviceQueue(STORE_A, true));
    await waitFor(() => expect(result.current).toEqual({ kind: "unreadable" }));
  });

  it("com o diálogo fechado e fora de ready não lê o disco; ao abrir, lê", async () => {
    const runtime = runtimeReading(
      Promise.resolve([
        workspace(STORE_A, { pending: 4, rejected: 0, sending: 0 }),
      ])
    );
    setDevice(runtime, snapshotOf("expired"));
    const { result, rerender } = renderHook(
      ({ active }) => useDeviceQueue(STORE_A, active),
      { initialProps: { active: false } }
    );
    expect(result.current).toEqual({ kind: "unknown" });
    expect(runtime.logoutWorkspaces).not.toHaveBeenCalled();

    rerender({ active: true });
    await waitFor(() =>
      expect(result.current).toEqual({
        counts: { pending: 4, rejected: 0, sending: 0 },
        kind: "counted",
      })
    );
    expect(runtime.logoutWorkspaces).toHaveBeenCalledTimes(1);
  });

  it("uma leitura nova volta a desconhecida em vez de manter a fila da leitura anterior", async () => {
    const second = deferred<LogoutWorkspace[]>();
    const runtime = runtimeReading(
      Promise.resolve([
        workspace(STORE_A, { pending: 3, rejected: 0, sending: 0 }),
      ]),
      second.promise
    );
    setDevice(runtime, snapshotOf("off"));
    const { result, rerender } = renderHook(
      ({ store }) => useDeviceQueue(store, true),
      { initialProps: { store: STORE_A } }
    );
    await waitFor(() =>
      expect(result.current).toEqual({
        counts: { pending: 3, rejected: 0, sending: 0 },
        kind: "counted",
      })
    );

    rerender({ store: STORE_B });
    expect(result.current).toEqual({ kind: "unknown" });
    expect(runtime.logoutWorkspaces).toHaveBeenCalledTimes(2);
  });

  it("a resposta do disco de uma loja superada não vale: fica a da loja nova, mesmo chegando depois", async () => {
    const readA = deferred<LogoutWorkspace[]>();
    const readB = deferred<LogoutWorkspace[]>();
    setDevice(runtimeReading(readA.promise, readB.promise), snapshotOf("off"));
    const { result, rerender } = renderHook(
      ({ store }) => useDeviceQueue(store, true),
      { initialProps: { store: STORE_A } }
    );
    rerender({ store: STORE_B });

    await act(async () => {
      readB.resolve([
        workspace(STORE_B, { pending: 2, rejected: 0, sending: 0 }),
      ]);
      await readB.promise;
    });
    await waitFor(() =>
      expect(result.current).toEqual({
        counts: { pending: 2, rejected: 0, sending: 0 },
        kind: "counted",
      })
    );

    await act(async () => {
      readA.resolve([
        workspace(STORE_A, { pending: 7, rejected: 0, sending: 0 }),
      ]);
      await readA.promise;
      await drain();
    });
    expect(result.current).toEqual({
      counts: { pending: 2, rejected: 0, sending: 0 },
      kind: "counted",
    });
  });

  it("se o runtime fica pronto no meio da leitura, valem as contagens vivas do retrato, sem esperar o disco", async () => {
    const read = deferred<LogoutWorkspace[]>();
    const runtime = runtimeReading(read.promise);
    setDevice(runtime, snapshotOf("off"));
    const { result, rerender } = renderHook(() =>
      useDeviceQueue(STORE_A, true)
    );
    expect(result.current).toEqual({ kind: "unknown" });

    const live = { pending: 1, rejected: 0, sending: 1 };
    setDevice(runtime, snapshotOf("ready", live));
    rerender();
    expect(result.current).toEqual({ counts: live, kind: "counted" });

    await act(async () => {
      read.resolve([
        workspace(STORE_A, { pending: 9, rejected: 0, sending: 0 }),
      ]);
      await read.promise;
      await drain();
    });
    expect(result.current).toEqual({ counts: live, kind: "counted" });
  });
});
