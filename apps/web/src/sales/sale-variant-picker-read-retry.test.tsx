// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VariantSearch } from "./sale-variant-picker";

const mocks = vi.hoisted(() => ({ listBalances: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown, options: unknown) =>
        mocks.listBalances(input, options),
    },
  },
}));

const ORGANIZATION_ID = "org-1";
const GRAY_SHIRT = "Camiseta Cinza";
const BLUE_SHIRT = "Camiseta Azul";
const OPENING_SHIRT = "Camiseta Aberta";
const RETRY = "Tentar novamente";
const FIRST_WAIT_MS = 1900;
const SECOND_WAIT_MS = 5000;

function entry(n: number, productName: string) {
  return {
    isDefaultVariant: true,
    listPrice: null,
    movingAverageCost: null,
    productId: "11111111-1111-4111-8111-111111111111",
    productName,
    productStatus: "active",
    quantity: 3,
    sku: `CAM-${n}`,
    updatedAt: "2026-10-09T12:00:00.000Z",
    values: [],
    variantId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    version: 1,
  } as InventoryBalanceEntryReadModel;
}

function page(...entries: InventoryBalanceEntryReadModel[]) {
  return { entries, nextCursor: null };
}

function failure(code: string, status: number) {
  return Object.assign(new Error(code), { code, status });
}

const passing = () => failure("SERVICE_UNAVAILABLE", 503);
const refusal = () => failure("FORBIDDEN", 403);

interface Call {
  input: { query?: string };
  signal: AbortSignal;
}

function calls(): Call[] {
  return mocks.listBalances.mock.calls.map((args) => {
    const [input, options] = args as [Call["input"], { signal: AbortSignal }];
    return { input, signal: options.signal };
  });
}

const ignore = () => undefined;

function mountSearch(localSearch?: () => Promise<never>) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const view = render(
    <VariantSearch
      error={undefined}
      id="line"
      localSearch={localSearch}
      onPick={ignore}
      organizationId={ORGANIZATION_ID}
    />
  );
  return view.getByRole("combobox") as HTMLInputElement;
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function type(input: HTMLInputElement, text: string) {
  act(() => {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
  });
  await advance(300);
}

/** The empty search the picker makes on opening answers at once, so the store has something to sell; `answers` serves the typed one in turn. */
function serve(...answers: Array<() => Promise<unknown>>) {
  const queue = [...answers];
  mocks.listBalances.mockImplementation((input: { query?: string }) => {
    if (input.query === undefined) {
      return Promise.resolve(page(entry(9, OPENING_SHIRT)));
    }
    const next = queue.shift();
    return next ? next() : Promise.reject(new Error("unexpected_call"));
  });
}

function typedCalls() {
  return calls().filter((call) => call.input.query !== undefined);
}

function optionNames() {
  return Array.from(document.querySelectorAll("[role=option]")).map(
    (node) => node.textContent ?? ""
  );
}

function hasText(text: string) {
  return (document.body.textContent ?? "").includes(text);
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.listBalances.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("VariantSearch read retry", () => {
  it("tries again after a passing failure and shows the options with no error", async () => {
    serve(
      () => Promise.reject(passing()),
      () => Promise.resolve(page(entry(1, GRAY_SHIRT)))
    );
    const input = mountSearch();
    await type(input, "cinza");
    expect(typedCalls()).toHaveLength(1);
    await advance(FIRST_WAIT_MS);
    expect(typedCalls()).toHaveLength(2);
    expect(optionNames().some((name) => name.includes(GRAY_SHIRT))).toBe(true);
    expect(hasText(RETRY)).toBe(false);
    expect(document.querySelector("[role=alert]")).toBeNull();
  });

  it("shows today's error and the retry button after exactly three calls", async () => {
    serve(
      () => Promise.reject(passing()),
      () => Promise.reject(passing()),
      () => Promise.reject(passing())
    );
    const input = mountSearch();
    await type(input, "cinza");
    await advance(FIRST_WAIT_MS);
    expect(hasText(RETRY)).toBe(false);
    await advance(SECOND_WAIT_MS);
    expect(typedCalls()).toHaveLength(3);
    expect(hasText("Não foi possível carregar as variantes.")).toBe(true);
    expect(hasText(RETRY)).toBe(true);
    await advance(10_000);
    expect(typedCalls()).toHaveLength(3);
  });

  it("shows a refusal at once, after a single call", async () => {
    serve(() => Promise.reject(refusal()));
    const input = mountSearch();
    await type(input, "cinza");
    expect(typedCalls()).toHaveLength(1);
    expect(
      hasText("Sua conta não tem acesso a esta loja ou a esta ação.")
    ).toBe(true);
    await advance(10_000);
    expect(typedCalls()).toHaveLength(1);
  });

  it("drops the old search, aborts its call and shows only the new one when the person types again during the wait", async () => {
    serve(
      () => Promise.reject(passing()),
      () => Promise.resolve(page(entry(2, BLUE_SHIRT)))
    );
    const input = mountSearch();
    await type(input, "cinza");
    expect(typedCalls()).toHaveLength(1);
    await type(input, "azul");
    await advance(10_000);
    const made = typedCalls();
    expect(made).toHaveLength(2);
    expect(made[0]?.input.query).toBe("cinza");
    expect(made[0]?.signal.aborted).toBe(true);
    expect(made[1]?.input.query).toBe("azul");
    expect(made[1]?.signal.aborted).toBe(false);
    expect(optionNames().some((name) => name.includes(BLUE_SHIRT))).toBe(true);
    expect(hasText(GRAY_SHIRT)).toBe(false);
    expect(hasText(RETRY)).toBe(false);
  });

  it("aborts the call in progress and never calls again when the search is left", async () => {
    serve(() => new Promise(() => undefined));
    const input = mountSearch();
    await type(input, "cinza");
    const [first] = typedCalls();
    expect(first?.signal.aborted).toBe(false);
    cleanup();
    await advance(1000);
    expect(first?.signal.aborted).toBe(true);
    expect(typedCalls()).toHaveLength(1);
  });

  it("makes no call to the server with a device search", async () => {
    const localSearch = vi.fn(() =>
      Promise.resolve({ entries: [], more: false } as never)
    );
    const input = mountSearch(localSearch);
    await type(input, "cinza");
    expect(localSearch).toHaveBeenCalled();
    expect(mocks.listBalances).not.toHaveBeenCalled();
  });
});
