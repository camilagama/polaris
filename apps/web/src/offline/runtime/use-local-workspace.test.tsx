// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OfflineRuntime, RuntimeSnapshot } from "./offline-runtime";
import { useLocalWorkspace } from "./use-local-workspace";

interface FakeState {
  runtime: OfflineRuntime | null;
  snapshot: RuntimeSnapshot | null;
  stores: { organizationId: string } | null;
}

const state = vi.hoisted(
  (): FakeState => ({ runtime: null, snapshot: null, stores: null })
);

vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => state.runtime,
  useRuntimeSnapshot: () => state.snapshot,
}));

function readySnapshot(overrides: Partial<RuntimeSnapshot> = {}) {
  return {
    bootstrapped: true,
    dataVersion: 3,
    online: false,
    phase: "ready",
    sessionRefused: false,
    ...overrides,
  } as RuntimeSnapshot;
}

function fakeRuntime(): OfflineRuntime {
  return { context: () => state.stores } as unknown as OfflineRuntime;
}

describe("useLocalWorkspace", () => {
  beforeEach(() => {
    state.runtime = fakeRuntime();
    state.snapshot = readySnapshot();
    state.stores = { organizationId: "loja-a" };
  });

  afterEach(() => {
    cleanup();
  });

  it("devolve as lojas, a versão dos dados e o estado de rede quando está pronto e é a mesma loja", () => {
    const { result } = renderHook(() => useLocalWorkspace("loja-a"));

    expect(result.current).toEqual({
      dataVersion: 3,
      online: false,
      runtime: state.runtime,
      stores: state.stores,
    });
    expect(result.current?.stores).toBe(state.stores);
  });

  it("não vale com a sessão recusada pelo servidor", () => {
    state.snapshot = readySnapshot({ sessionRefused: true });

    const { result } = renderHook(() => useLocalWorkspace("loja-a"));

    expect(result.current).toBeNull();
  });

  it("não vale com as lojas abertas de outra organização", () => {
    state.stores = { organizationId: "loja-b" };

    const { result } = renderHook(() => useLocalWorkspace("loja-a"));

    expect(result.current).toBeNull();
  });

  it.each([
    [
      "fora de pronto",
      () => ({ snapshot: readySnapshot({ phase: "starting" }) }),
    ],
    [
      "sem cópia completa",
      () => ({ snapshot: readySnapshot({ bootstrapped: false }) }),
    ],
    ["sem runtime", () => ({ runtime: null })],
    ["sem snapshot", () => ({ snapshot: null })],
    ["sem lojas abertas", () => ({ stores: null })],
  ] as const)("não vale %s", (_name, change) => {
    Object.assign(state, change());

    const { result } = renderHook(() => useLocalWorkspace("loja-a"));

    expect(result.current).toBeNull();
  });

  it("mantém o mesmo objeto sem mudança e troca quando a versão dos dados sobe", () => {
    const { result, rerender } = renderHook(() => useLocalWorkspace("loja-a"));
    const first = result.current;
    expect(first).not.toBeNull();

    rerender();
    expect(result.current).toBe(first);

    state.snapshot = readySnapshot({ dataVersion: 4 });
    rerender();

    expect(result.current).not.toBe(first);
    expect(result.current?.dataVersion).toBe(4);
  });

  it("troca de loja na mesma tela: a cópia de uma não serve à outra", () => {
    const { result, rerender } = renderHook(({ id }) => useLocalWorkspace(id), {
      initialProps: { id: "loja-a" },
    });
    expect(result.current).not.toBeNull();

    rerender({ id: "loja-b" });

    expect(result.current).toBeNull();
  });

  it("acompanha a mudança de rede", () => {
    const { result, rerender } = renderHook(() => useLocalWorkspace("loja-a"));
    expect(result.current?.online).toBe(false);

    state.snapshot = readySnapshot({ online: true });
    rerender();

    expect(result.current?.online).toBe(true);
  });
});
