// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import type { PendingSale } from "../offline/sale-confirm";
import { usePendingSales } from "./pending-sales";

const reads = vi.hoisted(() => ({ pendingSales: vi.fn() }));

vi.mock("../offline/sale-confirm", () => reads);

interface Deferred {
  promise: Promise<PendingSale[]>;
  resolve: (sales: PendingSale[]) => void;
}

function deferred(): Deferred {
  let resolve: Deferred["resolve"] = () => undefined;
  const promise = new Promise<PendingSale[]>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const pending = (commandId: string): PendingSale => ({
  code: null,
  commandId,
  lineCount: 1,
  occurredAt: "2026-10-23T15:30:00.000Z",
  state: "pending",
  totalDue: "10.00",
  unitCount: 1,
});

const outbox = {};

const workspaceAt = (dataVersion: number) =>
  ({ dataVersion, stores: { outbox } }) as unknown as LocalWorkspace;

describe("usePendingSales", () => {
  beforeEach(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    reads.pendingSales.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("sem workspace devolve lista vazia e não lê a fila", () => {
    const { result } = renderHook(() => usePendingSales(null));

    expect(result.current).toEqual([]);
    expect(reads.pendingSales).not.toHaveBeenCalled();
  });

  it("perder o workspace esvazia a lista sem nova leitura", async () => {
    reads.pendingSales.mockResolvedValueOnce([pending("A")]);
    const { rerender, result } = renderHook(
      ({ workspace }: { workspace: LocalWorkspace | null }) =>
        usePendingSales(workspace),
      { initialProps: { workspace: workspaceAt(0) as LocalWorkspace | null } }
    );
    await waitFor(() => expect(result.current).toEqual([pending("A")]));

    rerender({ workspace: null });

    await waitFor(() => expect(result.current).toEqual([]));
    expect(reads.pendingSales).toHaveBeenCalledTimes(1);
  });

  it("leitura antiga que responde depois da nova não sobrescreve a lista", async () => {
    const first = deferred();
    const second = deferred();
    reads.pendingSales
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { rerender, result } = renderHook(
      ({ version }) => usePendingSales(workspaceAt(version)),
      { initialProps: { version: 0 } }
    );
    expect(reads.pendingSales).toHaveBeenCalledTimes(1);

    rerender({ version: 1 });
    expect(reads.pendingSales).toHaveBeenCalledTimes(2);
    expect(reads.pendingSales).toHaveBeenLastCalledWith(outbox);

    await act(async () => {
      second.resolve([pending("B")]);
      await second.promise;
    });
    expect(result.current).toEqual([pending("B")]);

    await act(async () => {
      first.resolve([pending("A")]);
      await first.promise;
    });
    expect(result.current).toEqual([pending("B")]);
  });

  it("desmontar antes da resposta não atualiza a lista", async () => {
    const read = deferred();
    reads.pendingSales.mockReturnValueOnce(read.promise);
    const { result, unmount } = renderHook(() =>
      usePendingSales(workspaceAt(0))
    );

    unmount();
    await act(async () => {
      read.resolve([pending("A")]);
      await read.promise;
    });

    expect(result.current).toEqual([]);
  });
});
