// @vitest-environment happy-dom
import type { SaleListEntryReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { filterLocalSales } from "./local-history";
import { SaleHistoryList } from "./sale-history-list";
import {
  emptyHistoryFilters,
  historyLoaded,
  historyRows,
  initialHistoryState,
  type SalePage,
} from "./sale-history-model";

const WHITESPACE = /\s+/g;

const sale = (
  n: number,
  overrides: Partial<SaleListEntryReadModel> = {}
): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:00.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: `0199c2d0-0000-7000-8000-00000000000${n}`,
  itemCount: 1,
  occurredAt: `2026-10-14T12:0${9 - n}:00.000Z`,
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
  ...overrides,
});

const SALES = [
  sale(1, { firstItemLabel: "Relógio Ímã — Azul" }),
  sale(2, { firstItemLabel: "Boné", itemCount: 2 }),
  sale(3, { firstItemLabel: "Calça jeans — 40 / Preta", itemCount: 4 }),
  // kept on the device, or answered by the server, from before the list named the item
  sale(4, { itemCount: 3 }),
  sale(5),
];

const WHAT_WAS_SOLD = [
  "Relógio Ímã · Azul",
  "Boné e mais 1 item",
  "Calça jeans · 40 / Preta e mais 3 itens",
  "3 itens",
  "1 item",
];

/** The two reads of the list: the server's page, and the device's copy when there is no connection. */
const READS: [string, boolean, () => SalePage][] = [
  ["com conexão", false, () => ({ hasMore: false, sales: SALES })],
  ["sem conexão", true, () => filterLocalSales(SALES, emptyHistoryFilters)],
];

function supportLines(page: SalePage, offline: boolean): string[] {
  const rows = historyRows(historyLoaded(initialHistoryState(), page, "key"));
  document.body.innerHTML = renderToStaticMarkup(
    <SaleHistoryList offline={offline} rows={rows} />
  );
  return [...document.querySelectorAll("li p.text-support")].map((line) =>
    (line.textContent ?? "").replace(WHITESPACE, " ").trim()
  );
}

describe("what the line of the history says was sold", () => {
  it.each(READS)(
    "%s: names the first item, counts the others, and falls back to the count without a label",
    (_name, offline, read) => {
      const lines = supportLines(read(), offline);

      expect(lines).toHaveLength(SALES.length);
      for (const [index, sold] of WHAT_WAS_SOLD.entries()) {
        expect(lines[index]).toMatch(
          new RegExp(
            `^14/10/2026, \\d\\d:\\d\\d · Pix · ${sold.replace("/", "\\/")}$`
          )
        );
      }
    }
  );
});
