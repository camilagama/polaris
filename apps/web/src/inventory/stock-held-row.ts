import type {
  InventoryBalanceEntryReadModel,
  InventoryBalanceReadModel,
} from "@polaris/contracts";
import { useEffect } from "react";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import {
  filterLocalStockEntries,
  localStockEntries,
  readLocalCatalog,
} from "../offline/local-stock-entries";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import {
  entryWithBalance,
  stockEntryRequest,
  type StockFilters,
  type StockListState,
} from "./stock-list-model";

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
   * The search and filters asked for when the work ended. Until the list is read for others, the row stays with the
   * result or the emptied form: taking it out at that instant would hide what was just recorded.
   */
  endedIn: string | null;
  entry: InventoryBalanceEntryReadModel;
}

function filtersKey({
  includeArchived,
  query,
  stock,
  unknownCost,
}: StockFilters): string {
  return JSON.stringify([query, stock, unknownCost, includeArchived]);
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
  asked: StockFilters
): StockHeldRow {
  return held.busy === busy
    ? held
    : { ...held, busy, endedIn: busy ? null : filtersKey(asked) };
}

/** The list was read for a search or filter chosen after the work ended, whether or not it brought the row. */
export function heldRowSuperseded(
  held: StockHeldRow,
  asked: StockFilters,
  read: StockFilters | null
): boolean {
  return (
    held.endedIn !== null &&
    read !== null &&
    held.endedIn !== filtersKey(asked) &&
    filtersKey(read) === filtersKey(asked)
  );
}

/** Nothing keeps the row any more: going back to an earlier search does not bring it back by itself. */
export function heldRowGone(held: StockHeldRow): StockHeldRow {
  return held.endedIn === null ? held : { ...held, endedIn: null };
}

/** The list brought the row again: the copy follows it. */
export function heldRowRead(
  held: StockHeldRow,
  entry: InventoryBalanceEntryReadModel,
  costUnavailable: boolean
): StockHeldRow {
  return held.entry === entry ? held : { ...held, costUnavailable, entry };
}

/** The row of the open panel as the server gave it; `undefined` while the device's copy is all there is. */
export function heldRowFromServer(
  held: StockHeldRow | undefined,
  offline: boolean
): InventoryBalanceEntryReadModel | undefined {
  return offline || held?.costUnavailable ? undefined : held?.entry;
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

/**
 * Whether a row the list does not have stays on the page. A search still being read has not taken it out yet, so an
 * answer that arrives in between does not depend on which of the two came first.
 */
export function keepsHeldRow(
  held: StockHeldRow,
  asked: StockFilters,
  read: StockFilters | null
): boolean {
  if (held.busy) {
    return true;
  }
  return (
    held.endedIn !== null &&
    (held.endedIn === filtersKey(asked) ||
      (read !== null && filtersKey(read) !== filtersKey(asked)))
  );
}

interface StockEntryRead {
  isCurrent: () => boolean;
  organizationId: string;
  /** With `writer`, the device's copy answers instead of the server. */
  outbox: LocalWorkspace["stores"]["outbox"] | undefined;
  variantId: string;
  writer: LocalWorkspace["stores"]["writer"] | undefined;
}

/** One variant by id, whatever the list is showing; `undefined` when it is not there. */
export function readStockEntry({
  isCurrent,
  organizationId,
  outbox,
  variantId,
  writer,
}: StockEntryRead): Promise<InventoryBalanceEntryReadModel | undefined> {
  return writer && outbox
    ? readLocalCatalog(writer, outbox).then(
        (rows) =>
          filterLocalStockEntries(localStockEntries(rows), {
            productStatus: "all",
            variantIds: [variantId],
          }).entries[0]
      )
    : readWithRetry(
        (signal) =>
          orpcClient.inventory.listBalances(
            stockEntryRequest(organizationId, variantId),
            { signal }
          ),
        { isCurrent }
      ).then((page) => page.entries[0]);
}

interface KeptEntryRead {
  entries: StockListState["entries"];
  local: LocalWorkspace | null;
  onRead: (
    entry: InventoryBalanceEntryReadModel,
    costUnavailable: boolean
  ) => void;
  organizationId: string;
  status: StockListState["status"];
  /** The variant of the kept row; `null` while no row is kept. */
  variantId: string | null;
}

/**
 * Reads the kept variant again after each read of the list that does not bring it: its balance is what the person
 * checks before discarding a movement in doubt, so it cannot stay as it was when the row left the list.
 * The link's panel reads its cost through here too, with no rows as `entries`: once each time `variantId` appears.
 */
export function useReadKeptEntry({
  entries,
  local,
  onRead,
  organizationId,
  status,
  variantId,
}: KeptEntryRead): void {
  // the device's collections are only looked at while a row is kept
  const stores = variantId === null ? undefined : local?.stores;
  const writer = stores?.writer;
  const outbox = stores?.outbox;
  useEffect(() => {
    if (
      variantId === null ||
      status !== "ready" ||
      entries.some((entry) => entry.variantId === variantId)
    ) {
      return;
    }
    let current = true;
    readStockEntry({
      isCurrent: () => current,
      organizationId,
      outbox,
      variantId,
      writer,
    })
      .then((entry) => {
        if (current && entry) {
          onRead(entry, writer !== undefined);
        }
      })
      // the row keeps its last read, and the next read of the list tries again
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [entries, onRead, organizationId, outbox, status, variantId, writer]);
}
