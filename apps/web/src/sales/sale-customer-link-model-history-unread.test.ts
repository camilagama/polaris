import type { SaleCustomerLinkReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  historyRows,
  initialLinkPanelState,
  linkLoaded,
  linkLoadFailed,
  linkLoading,
} from "./sale-customer-link-model";

const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";

const withHistory: SaleCustomerLinkReadModel = {
  current: { customerId: ana, version: 1 },
  history: [
    {
      action: "assign",
      createdAt: "2026-05-01T12:00:00.000Z",
      customerId: ana,
      version: 1,
    },
  ],
  saleId,
};

describe("historyRows while the link of the sale is not read", () => {
  it("has no rows before the first read answers", () => {
    expect(historyRows(initialLinkPanelState())).toEqual([]);
  });

  it("has no rows when the first read failed", () => {
    const failed = linkLoadFailed(
      initialLinkPanelState(),
      new Error("sem rede")
    );
    expect(historyRows(failed)).toEqual([]);
  });

  it("drops the rows it had when a later read of the link fails", () => {
    const loaded = linkLoaded(initialLinkPanelState(), withHistory);
    expect(historyRows(loaded)).toHaveLength(1);
    expect(historyRows(linkLoadFailed(loaded, new Error("sem rede")))).toEqual(
      []
    );
  });

  it("has no rows while a new read runs after a failure, and has them again once it answers", () => {
    const failed = linkLoadFailed(
      initialLinkPanelState(),
      new Error("sem rede")
    );
    const retrying = linkLoading(failed);
    expect(historyRows(retrying)).toEqual([]);
    expect(historyRows(linkLoaded(retrying, withHistory))).toHaveLength(1);
  });
});
