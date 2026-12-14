import { describe, expect, it } from "vitest";
import {
  emptyHistoryFilters,
  HISTORY_QUERY_MAX,
  historyListRequest,
  SALES_PAGE_SIZE,
} from "./sale-history-model";

const organizationId = "org_1";
const LONG = 150;

function digits(length: number): string {
  return Array.from({ length }, (_, index) => String(index % 10)).join("");
}

describe("historyListRequest cuts the text filters to the server limit", () => {
  it("sends at most 100 characters of the customer, the first ones", () => {
    const customer = digits(LONG);
    const request = historyListRequest(
      organizationId,
      { ...emptyHistoryFilters, customer },
      0
    );
    expect(HISTORY_QUERY_MAX).toBe(100);
    expect(request.customerQuery).toBe(customer.slice(0, 100));
    expect(request.customerQuery).toHaveLength(100);
    expect(request).not.toHaveProperty("query");
  });

  it("sends at most 100 characters of the sold product, the first ones", () => {
    const query = digits(LONG);
    const request = historyListRequest(
      organizationId,
      { ...emptyHistoryFilters, query },
      0
    );
    expect(request.query).toBe(query.slice(0, 100));
    expect(request.query).toHaveLength(100);
    expect(request).not.toHaveProperty("customerQuery");
  });

  it("cuts each text on its own: the long one is cut and the short one is not", () => {
    const longText = digits(LONG);
    const customerLong = historyListRequest(
      organizationId,
      { ...emptyHistoryFilters, customer: longText, query: "camiseta" },
      0
    );
    expect(customerLong.customerQuery).toHaveLength(100);
    expect(customerLong.query).toBe("camiseta");

    const queryLong = historyListRequest(
      organizationId,
      { ...emptyHistoryFilters, customer: "ana", query: longText },
      0
    );
    expect(queryLong.customerQuery).toBe("ana");
    expect(queryLong.query).toHaveLength(100);
  });

  it("keeps a text of exactly 100 characters whole", () => {
    const text = digits(100);
    const request = historyListRequest(
      organizationId,
      { ...emptyHistoryFilters, customer: text, query: text },
      0
    );
    expect(request.customerQuery).toBe(text);
    expect(request.query).toBe(text);
  });
});

describe("historyListRequest leaves the rest of the request as it was", () => {
  it("sends a short text with only the trim", () => {
    const request = historyListRequest(
      organizationId,
      { ...emptyHistoryFilters, customer: "  ana ", query: " camiseta " },
      0
    );
    expect(request.customerQuery).toBe("ana");
    expect(request.query).toBe("camiseta");
  });

  it("trims before it cuts, so leading spaces do not use up the limit", () => {
    const text = digits(100);
    const request = historyListRequest(
      organizationId,
      { ...emptyHistoryFilters, customer: `   ${text}`, query: `  ${text}` },
      0
    );
    expect(request.customerQuery).toBe(text);
    expect(request.query).toBe(text);
  });

  it("leaves the key out when the text is empty, with the date, the status and the offset as given", () => {
    expect(
      historyListRequest(
        organizationId,
        {
          customer: "   ",
          from: "2026-05-01",
          query: "",
          status: "cancelled",
          to: "2026-05-31",
        },
        100
      )
    ).toEqual({
      limit: SALES_PAGE_SIZE,
      occurredFrom: "2026-05-01",
      occurredTo: "2026-05-31",
      offset: 100,
      organizationId,
      status: "cancelled",
    });
  });
});
