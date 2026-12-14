// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STOCK_QUERY_MAX } from "../catalog/products-link-model";
import { VariantSearch } from "./sale-variant-picker";

const mounted: (() => void)[] = [];
const ignore = () => undefined;

function mountSearch(localSearch: (query: string) => Promise<never>) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <VariantSearch
        error={undefined}
        id="line"
        localSearch={localSearch}
        onPick={ignore}
        organizationId="org-1"
      />
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const input = host.querySelector("input");
  if (!input) {
    throw new Error("the search did not draw its field");
  }
  return input;
}

function type(input: HTMLInputElement, text: string) {
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    setValue?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.useRealTimers();
});

describe("VariantSearch without a connection", () => {
  it("hands the device search the first 100 characters, like the server request", async () => {
    const localSearch = vi.fn(() =>
      Promise.resolve({ entries: [], more: false } as never)
    );
    const input = mountSearch(localSearch);
    type(input, `${"a".repeat(STOCK_QUERY_MAX)}${"b".repeat(50)}`);
    await act(async () => {
      await Promise.resolve();
    });
    expect(localSearch).toHaveBeenLastCalledWith("a".repeat(STOCK_QUERY_MAX));
  });

  it("hands a short search over with only the trim", async () => {
    const localSearch = vi.fn(() =>
      Promise.resolve({ entries: [], more: false } as never)
    );
    const input = mountSearch(localSearch);
    type(input, "  azul ");
    await act(async () => {
      await Promise.resolve();
    });
    expect(localSearch).toHaveBeenLastCalledWith("azul");
  });
});
