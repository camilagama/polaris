// @vitest-environment happy-dom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PENDING_SEND_TEXT, SENDING_TEXT } from "../lib/send-state-text";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import type { PendingSale } from "../offline/sale-confirm";
import { pendingStateLabels, usePendingSales } from "./pending-sales";

const reads = vi.hoisted(() => ({ pendingSales: vi.fn() }));

vi.mock("../offline/sale-confirm", () => reads);

const pending = (commandId: string): PendingSale => ({
  code: null,
  commandId,
  lineCount: 1,
  occurredAt: "2026-10-23T15:30:00.000Z",
  state: "pending",
  totalDue: "10.00",
  unitCount: 1,
});

const workspace = {
  dataVersion: 0,
  stores: { outbox: {} },
} as unknown as LocalWorkspace;

describe("the labels of a sale that waits on the device", () => {
  it("names each state the way the person sees it", () => {
    expect(pendingStateLabels).toEqual({
      needs_attention: "Precisa de ação",
      pending: PENDING_SEND_TEXT,
      rejected: "Recusada pelo Polaris",
      syncing: SENDING_TEXT,
    });
    expect(PENDING_SEND_TEXT).not.toBe(SENDING_TEXT);
  });
});

describe("usePendingSales reads of the queue", () => {
  beforeEach(() => {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
    reads.pendingSales.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("returns every sale the queue holds, in the order it gave", async () => {
    reads.pendingSales.mockResolvedValue([
      pending("A"),
      pending("B"),
      pending("C"),
    ]);
    const { result } = renderHook(() => usePendingSales(workspace));
    await waitFor(() => expect(result.current).toHaveLength(3));
    expect(result.current.map((sale) => sale.commandId)).toEqual([
      "A",
      "B",
      "C",
    ]);
  });

  it("keeps the list empty, and the failed read handled, when the queue cannot be read", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      reads.pendingSales.mockRejectedValue(new Error("storage_blocked"));
      const { result } = renderHook(() => usePendingSales(workspace));
      await waitFor(() => expect(reads.pendingSales).toHaveBeenCalledTimes(1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(result.current).toEqual([]);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });
});
