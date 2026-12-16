// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deleteCall = vi.hoisted(() => vi.fn());
const getVariants = vi.hoisted(() => vi.fn());
const listBalances = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances },
    product: { delete: deleteCall, getVariants },
  },
}));
vi.mock("./product-commands", () => ({
  keepLocalRow: () => Promise.resolve(),
}));

import { useProductDelete } from "./use-product-delete";

const PRODUCT: ProductReadModel = {
  archivedAt: "2026-10-14T12:00:00.000Z",
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Produto 1",
  organizationId: "org",
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};

const STOCK_REFUSAL = {
  code: "CONFLICT",
  data: { reason: "product_stock_not_empty" },
};

interface Deadline {
  controller: AbortController;
  milliseconds: number;
}

let deadlines: Deadline[];

function expireDeadlines() {
  for (const { controller } of deadlines) {
    controller.abort(new DOMException("timed out", "TimeoutError"));
  }
}

/** Settles only when the signal aborts, as a read that never answers does. */
function hangUntilAborted(
  _input: unknown,
  options: { signal: AbortSignal }
): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (options.signal.aborted) {
      reject(options.signal.reason);
      return;
    }
    options.signal.addEventListener("abort", () =>
      reject(options.signal.reason)
    );
  });
}

function mount() {
  return renderHook(() =>
    useProductDelete({
      isLoading: false,
      onDeleted: () => undefined,
      onStart: () => undefined,
      organizationId: "org",
      products: [PRODUCT],
      refresh: () => undefined,
      workspace: null,
    })
  );
}

function startDelete(hook: ReturnType<typeof mount>) {
  act(() => {
    hook.result.current.ask(PRODUCT, [PRODUCT]);
  });
  let finished: Promise<void> = Promise.resolve();
  act(() => {
    finished = hook.result.current.confirm();
  });
  return finished;
}

async function confirmDelete(hook: ReturnType<typeof mount>) {
  act(() => {
    hook.result.current.ask(PRODUCT, [PRODUCT]);
  });
  await act(async () => {
    await hook.result.current.confirm();
  });
}

async function settle() {
  await act(async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
  });
}

beforeEach(() => {
  deadlines = [];
  deleteCall.mockReset();
  getVariants.mockReset();
  listBalances.mockReset();
  vi.spyOn(AbortSignal, "timeout").mockImplementation(
    (milliseconds: number) => {
      const controller = new AbortController();
      deadlines.push({ controller, milliseconds });
      return controller.signal;
    }
  );
  deleteCall.mockRejectedValue(STOCK_REFUSAL);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the refusal for stock when the balance read does not answer", () => {
  it.each([
    [
      "getVariants",
      () => {
        getVariants.mockImplementation(hangUntilAborted);
      },
    ],
    [
      "listBalances",
      () => {
        getVariants.mockResolvedValue({ variants: [{ id: "v1" }] });
        listBalances.mockImplementation(hangUntilAborted);
      },
    ],
  ])(
    "shows the refusal without the quantity and frees Cancel when %s hangs",
    async (_label, arrange) => {
      arrange();
      const hook = mount();

      const finished = startDelete(hook);
      await settle();

      expect(hook.result.current.pending).toBe(true);
      expect(hook.result.current.refusal).toBeNull();

      await act(async () => {
        expireDeadlines();
        await finished;
      });

      expect(hook.result.current.pending).toBe(false);
      expect(hook.result.current.refusal?.text).toContain("ainda tem estoque.");

      act(() => {
        hook.result.current.cancel();
      });

      expect(hook.result.current.target).toBeNull();
      expect(hook.result.current.refusal).toBeNull();
    }
  );

  it("gives both reads the same signal, from a single 5 s deadline", async () => {
    getVariants.mockResolvedValue({ variants: [{ id: "v1" }] });
    listBalances.mockResolvedValue({ entries: [{ quantity: 2 }] });
    const hook = mount();

    await confirmDelete(hook);

    const variantsSignal = getVariants.mock.calls[0]?.[1]?.signal;
    const balancesSignal = listBalances.mock.calls[0]?.[1]?.signal;
    expect(variantsSignal).toBeInstanceOf(AbortSignal);
    expect(balancesSignal).toBe(variantsSignal);
    expect(deadlines.map((item) => item.milliseconds)).toEqual([5000]);
  });

  it("still says the quantity when both reads answer in time", async () => {
    getVariants.mockResolvedValue({ variants: [{ id: "v1" }, { id: "v2" }] });
    listBalances.mockResolvedValue({
      entries: [{ quantity: 3 }, { quantity: 4 }],
    });
    const hook = mount();

    await confirmDelete(hook);

    expect(hook.result.current.refusal?.text).toContain(
      "ainda tem 7 em estoque"
    );
  });
});
