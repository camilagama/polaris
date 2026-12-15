// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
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

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

describe("o campo de busca do seletor de variante", () => {
  it("aceita no máximo os 100 caracteres que a busca usa", () => {
    const input = mountSearch(() => Promise.reject(new Error("unused")));
    expect(STOCK_QUERY_MAX).toBe(100);
    expect(input.getAttribute("maxlength")).toBe(String(STOCK_QUERY_MAX));
  });
});
