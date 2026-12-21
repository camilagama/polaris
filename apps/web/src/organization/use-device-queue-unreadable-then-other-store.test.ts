// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LogoutWorkspace } from "../offline/logout-guard";
import { useDeviceQueue } from "./use-device-queue";

const STORE_A = "0199c2d0-0000-7000-8000-00000000a001";
const STORE_B = "0199c2d0-0000-7000-8000-00000000b002";

const device = vi.hoisted(() => ({
  state: { runtime: null as unknown, snapshot: null as unknown },
}));

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => device.state.runtime,
  useRuntimeSnapshot: () => device.state.snapshot,
}));
vi.mock("../offline/outbox/outbox-on-disk", () => ({
  anyOutboxOnDisk: () => Promise.resolve(false),
}));

afterEach(cleanup);

describe("useDeviceQueue", () => {
  it("ao trocar de loja sem pedir nova leitura, a fila ilegível da anterior volta a desconhecida enquanto a nova é lida", async () => {
    let finishSecond: (workspaces: LogoutWorkspace[]) => void = () => undefined;
    const second = new Promise<LogoutWorkspace[]>((done) => {
      finishSecond = done;
    });
    const logoutWorkspaces = vi
      .fn()
      .mockReturnValueOnce(Promise.reject(new Error("indexeddb fechado")))
      .mockReturnValueOnce(second);
    device.state.runtime = { logoutWorkspaces };
    device.state.snapshot = {
      counts: { pending: 0, rejected: 0, sending: 0 },
      phase: "off",
    };

    const { result, rerender } = renderHook(
      ({ store }) => useDeviceQueue(store, true),
      { initialProps: { store: STORE_A } }
    );
    await waitFor(() => expect(result.current).toEqual({ kind: "unreadable" }));

    rerender({ store: STORE_B });
    await waitFor(() => expect(logoutWorkspaces).toHaveBeenCalledTimes(2));
    expect(result.current).toEqual({ kind: "unknown" });

    await act(async () => {
      finishSecond([]);
      await second;
    });
    await waitFor(() =>
      expect(result.current).toEqual({
        counts: { pending: 0, rejected: 0, sending: 0 },
        kind: "counted",
      })
    );
  });
});
