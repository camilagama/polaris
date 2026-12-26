import type {
  InventoryBalanceEntryReadModel,
  InventoryBalanceReadModel,
} from "@polaris/contracts";
import { entryWithBalance, type StockFilters } from "./stock-list-model";

/**
 * The row of the open panel, kept apart from the list: what the panel holds lives only in the panel, so its row has to
 * stay on the page when a search, a filter or a new read no longer brings it.
 */
export interface StockHeldRow {
  /** Something typed or picked, a command being sent or one of unknown outcome. */
  busy: boolean;
  /** The entry came from the device, which does not have the cost. */
  costUnavailable: boolean;
  /**
   * The filters the list had been read for when the work ended. Until it is read for others, the row stays with the
   * result or the emptied form: taking it out at that instant would hide what was just recorded.
   */
  endedIn: StockFilters | null;
  entry: InventoryBalanceEntryReadModel;
}

export function stockHeldRow(
  entry: InventoryBalanceEntryReadModel,
  costUnavailable: boolean
): StockHeldRow {
  return { busy: false, costUnavailable, endedIn: null, entry };
}

export function heldRowBusy(
  held: StockHeldRow,
  busy: boolean,
  readFilters: StockFilters | null
): StockHeldRow {
  return held.busy === busy
    ? held
    : { ...held, busy, endedIn: busy ? null : readFilters };
}

/** The list brought the row again: the copy follows it. */
export function heldRowRead(
  held: StockHeldRow,
  entry: InventoryBalanceEntryReadModel,
  costUnavailable: boolean
): StockHeldRow {
  return held.entry === entry ? held : { ...held, costUnavailable, entry };
}

export function heldRowBalance(
  held: StockHeldRow,
  balance: InventoryBalanceReadModel,
  updatedAt: string | null
): StockHeldRow {
  return {
    ...held,
    entry: entryWithBalance(held.entry, balance, updatedAt),
  };
}

/** Whether a row the list does not have stays on the page. */
export function keepsHeldRow(
  held: StockHeldRow,
  readFilters: StockFilters | null
): boolean {
  return held.busy || (held.endedIn !== null && held.endedIn === readFilters);
}
