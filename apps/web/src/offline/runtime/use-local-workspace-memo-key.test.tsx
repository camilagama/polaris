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
    online: true,
    phase: "ready",
    sessionRefused: false,
    ...overrides,
  } as RuntimeSnapshot;
}

function fakeRuntime(): OfflineRuntime {
  return { context: () => state.stores } as unknown as OfflineRuntime;
}

describe("useLocalWorkspace follows each input that decides it", () => {
  beforeEach(() => {
    state.runtime = fakeRuntime();
    state.snapshot = readySnapshot();
    state.stores = { organizationId: "loja-a" };
  });

  afterEach(() => {
    cleanup();
  });

  it("hands out the new runtime when only the runtime object changes", () => {
    const { result, rerender } = renderHook(() => useLocalWorkspace("loja-a"));
    const first = result.current?.runtime;

    state.runtime = fakeRuntime();
    rerender();

    expect(result.current?.runtime).toBe(state.runtime);
    expect(result.current?.runtime).not.toBe(first);
  });

  it("appears when only the phase becomes ready", () => {
    state.snapshot = readySnapshot({ phase: "starting" });
    const { result, rerender } = renderHook(() => useLocalWorkspace("loja-a"));
    expect(result.current).toBeNull();

    state.snapshot = readySnapshot();
    rerender();

    expect(result.current).not.toBeNull();
  });

  it("disappears when only the phase leaves ready", () => {
    const { result, rerender } = renderHook(() => useLocalWorkspace("loja-a"));
    expect(result.current).not.toBeNull();

    state.snapshot = readySnapshot({ phase: "expired" });
    rerender();

    expect(result.current).toBeNull();
  });

  it("appears when only the first full snapshot arrives", () => {
    state.snapshot = readySnapshot({ bootstrapped: false });
    const { result, rerender } = renderHook(() => useLocalWorkspace("loja-a"));
    expect(result.current).toBeNull();

    state.snapshot = readySnapshot();
    rerender();

    expect(result.current).not.toBeNull();
  });

  it("disappears when only the server refuses the session", () => {
    const { result, rerender } = renderHook(() => useLocalWorkspace("loja-a"));
    expect(result.current).not.toBeNull();

    state.snapshot = readySnapshot({ sessionRefused: true });
    rerender();

    expect(result.current).toBeNull();
  });
});
