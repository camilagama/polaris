import { describe, expect, it } from "vitest";
import { STOCK_QUERY_MAX } from "../catalog/products-link-model";
import { variantSearchRequest } from "./sale-variant-picker-model";

const organizationId = "org-1";

describe("variantSearchRequest search length", () => {
  it("sends only the first 100 characters, the most the server accepts", () => {
    const typed = `${"a".repeat(STOCK_QUERY_MAX)}${"b".repeat(50)}`;
    const request = variantSearchRequest(organizationId, typed);
    expect(request.query).toBe("a".repeat(STOCK_QUERY_MAX));
    expect(request.query).toHaveLength(STOCK_QUERY_MAX);
  });

  it("sends a short search with only the trim", () => {
    expect(variantSearchRequest(organizationId, "  azul ").query).toBe("azul");
  });

  it("leaves the search out when it is empty", () => {
    expect(variantSearchRequest(organizationId, "   ")).not.toHaveProperty(
      "query"
    );
  });
});
