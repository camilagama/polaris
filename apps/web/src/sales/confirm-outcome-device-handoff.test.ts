import { beforeEach, describe, expect, it, vi } from "vitest";

const queue = vi.hoisted(() => vi.fn());

vi.mock("./queue-offline-sale", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./queue-offline-sale")>()),
  queueOfflineSale: (input: unknown) => queue(input),
}));

import type { RuntimeContext } from "../offline/runtime/offline-runtime";
import { confirmOnDevice, type Prepared } from "./confirm-outcome";

const ITEMS = [
  { chargedUnitPrice: "49.90", listedUnitPrice: "59.90", variantId: "v-1" },
  { chargedUnitPrice: "11.00", listedUnitPrice: "12.50", variantId: "v-2" },
];

function prepared(): Prepared {
  return {
    attempt: { commandId: "attempt-1", fingerprint: "f" },
    request: {
      items: ITEMS,
      occurredAt: new Date(2026, 9, 14, 12, 30).toISOString(),
    },
  } as unknown as Prepared;
}

describe("what confirmOnDevice hands to the queue and remembers afterwards", () => {
  beforeEach(() => {
    queue.mockReset();
    queue.mockResolvedValue({ commandId: "c-1", stockWarnings: [] });
  });

  it("hands the queue the variant labels, so a stock warning names the line", async () => {
    const labels = new Map([["v-1", "Camiseta — Azul / M"]]);
    const stores = {} as RuntimeContext;
    const request = prepared();
    await confirmOnDevice(request, stores, labels);
    expect(queue).toHaveBeenCalledTimes(1);
    const input = queue.mock.calls[0]?.[0] as {
      labels: unknown;
      request: unknown;
      stores: unknown;
    };
    expect(input.labels).toBe(labels);
    expect(input.request).toBe(request.request);
    expect(input.stores).toBe(stores);
  });

  it("remembers the prices of every line of the queued sale for the next sale", async () => {
    const outcome = await confirmOnDevice(
      prepared(),
      {} as RuntimeContext,
      new Map()
    );
    expect(outcome.completed).toBe(true);
    expect(outcome.prices).toEqual({ day: "2026-10-14", lines: ITEMS });
  });
});
