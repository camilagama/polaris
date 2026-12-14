import { describe, expect, it } from "vitest";
import { STOCK_QUERY_MAX } from "../catalog/products-link-model";
import {
  defaultStockFilters,
  stockListRequest,
  stockSearchText,
} from "./stock-list-model";

const organizationId = "org-1";

function requestFor(query: string) {
  return stockListRequest(
    organizationId,
    { ...defaultStockFilters, query },
    null
  );
}

describe("stockListRequest search length", () => {
  it("sends only the first 100 characters, the most the server accepts", () => {
    const typed = `${"a".repeat(STOCK_QUERY_MAX)}${"b".repeat(50)}`;
    const request = requestFor(typed);
    expect(request.query).toBe("a".repeat(STOCK_QUERY_MAX));
    expect(request.query).toHaveLength(STOCK_QUERY_MAX);
  });

  it("keeps a 100-character search whole when spaces follow it", () => {
    const request = requestFor(`${"a".repeat(STOCK_QUERY_MAX)}   `);
    expect(request.query).toHaveLength(STOCK_QUERY_MAX);
  });

  it("sends a 99-character search untouched", () => {
    const typed = "a".repeat(STOCK_QUERY_MAX - 1);
    expect(requestFor(typed).query).toBe(typed);
  });

  it("leaves the search out when only spaces are typed", () => {
    expect(requestFor("     ")).not.toHaveProperty("query");
  });
});

describe("stockSearchText", () => {
  it("is what the device search gets: trimmed and at most 100 characters", () => {
    const typed = `  ${"a".repeat(STOCK_QUERY_MAX)}${"b".repeat(50)}`;
    expect(stockSearchText(typed)).toBe("a".repeat(STOCK_QUERY_MAX));
    expect(stockSearchText("  azul ")).toBe("azul");
  });
});
