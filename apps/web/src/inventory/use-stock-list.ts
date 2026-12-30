import type { InventoryBalanceReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LowStockThreshold } from "../lib/low-stock";
import { useMediaThumbsEnabled } from "../lib/media-thumbs-flag";
import { useDebouncedValue } from "../lib/use-debounced-value";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import {
  filterLocalStockEntries,
  localStockEntries,
  readLocalCatalog,
} from "../offline/local-stock-entries";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import {
  canLoadMoreStock,
  defaultStockFilters,
  initialStockListState,
  type StockFilters,
  type StockListState,
  stockBalanceUpdated,
  stockListRequest,
  stockLoadFailed,
  stockLoaded,
  stockLoading,
  stockMoreFailed,
  stockMoreLoaded,
  stockMoreStarted,
  stockSearchText,
} from "./stock-list-model";

const SEARCH_DELAY_MS = 300;

interface ReloadWaiter {
  /** Set once the read that was asked for has started, so an older read finishing first does not answer for it. */
  armed: boolean;
  organizationId: string;
  settle: (read: boolean) => void;
}

interface StockList {
  /** Applies a balance a command returned to its row. */
  applyBalance: (
    balance: InventoryBalanceReadModel,
    updatedAt: string | null
  ) => void;
  /** What the inputs show now; the list follows after the search pauses. */
  filters: StockFilters;
  /** The filter the list is being read for; the rows on screen are "load more"-able only when read for the same one. */
  listKey: string;
  loadMore: () => void;
  /** Reads the list again; the answer says whether the read that settled it succeeded (a newer read replaces an older one). */
  reload: () => Promise<boolean>;
  setFilters: (changes: Partial<StockFilters>) => void;
  state: StockListState;
}

/**
 * The stock list of an organization: one read per page, a debounced search,
 * and answers that arrive late for an older search are ignored.
 *
 * With a local workspace (no connection) the list is built from the device's
 * collections with the queue applied, whole and without pages, and read again
 * whenever the runtime says the local rows may have changed.
 */
export function useStockList(
  organizationId: string,
  local: LocalWorkspace | null = null,
  initialFilters: Partial<StockFilters> = {},
  localLowStockThreshold: LowStockThreshold = null
): StockList {
  const [filters, setFiltersState] = useState<StockFilters>(() => ({
    ...defaultStockFilters,
    ...initialFilters,
  }));
  const [state, setState] = useState(initialStockListState);
  const [reloadVersion, setReloadVersion] = useState(0);
  const withCover = useMediaThumbsEnabled();
  const latest = useRef(0);
  const waiters = useRef<ReloadWaiter[]>([]);
  const debouncedQuery = useDebouncedValue(filters.query, SEARCH_DELAY_MS);
  const { includeArchived, stock, unknownCost } = filters;
  const effective = useMemo<StockFilters>(
    () => ({ includeArchived, query: debouncedQuery, stock, unknownCost }),
    [debouncedQuery, includeArchived, stock, unknownCost]
  );

  const localWriter = local?.stores.writer;
  const localOutbox = local?.stores.outbox;
  const localVersion = local?.dataVersion ?? -1;
  const offline = localWriter !== undefined && localVersion >= 0;
  const listKey = useMemo(
    () => JSON.stringify([organizationId, offline, withCover, effective]),
    [effective, offline, organizationId, withCover]
  );

  useEffect(() => {
    // A new search, filter, organization or explicit reload starts over.
    latest.current += 1;
    const request = latest.current;
    // a read asked for another organization is never answered: nothing is said about it
    waiters.current = waiters.current.filter(
      (waiter) => waiter.organizationId === organizationId
    );
    for (const waiter of waiters.current) {
      waiter.armed = true;
    }
    const settleWaiters = (read: boolean) => {
      const settled = waiters.current.filter((waiter) => waiter.armed);
      waiters.current = waiters.current.filter((waiter) => !waiter.armed);
      for (const waiter of settled) {
        waiter.settle(read);
      }
    };
    setState(stockLoading);
    if (localWriter && localOutbox && localVersion >= 0) {
      readLocalCatalog(localWriter, localOutbox)
        .then((rows) => {
          if (request !== latest.current) {
            return;
          }
          // the device never holds the cost (ADR 0031): "Sem custo" has nothing to list here
          const { entries } = effective.unknownCost
            ? { entries: [] }
            : filterLocalStockEntries(localStockEntries(rows), {
                lowStockThreshold: localLowStockThreshold,
                productStatus: effective.includeArchived ? "all" : "active",
                query: stockSearchText(effective.query),
                stock: effective.stock,
              });
          setState((current) =>
            stockLoaded(
              current,
              { entries, nextCursor: null },
              listKey,
              effective,
              true
            )
          );
          settleWaiters(true);
        })
        .catch((error: unknown) => {
          if (request === latest.current) {
            setState((current) =>
              stockLoadFailed(current, error, listKey, "device")
            );
            settleWaiters(false);
          }
        });
      return () => {
        latest.current += 1;
      };
    }
    readWithRetry(
      (signal) =>
        orpcClient.inventory.listBalances(
          stockListRequest(organizationId, effective, null, withCover),
          { signal }
        ),
      { isCurrent: () => request === latest.current }
    )
      .then((page) => {
        if (request === latest.current) {
          setState((current) => stockLoaded(current, page, listKey, effective));
          settleWaiters(true);
        }
      })
      .catch((error: unknown) => {
        if (request === latest.current) {
          setState((current) => stockLoadFailed(current, error, listKey));
          settleWaiters(false);
        }
      });
    return () => {
      latest.current += 1;
    };
  }, [
    effective,
    listKey,
    localLowStockThreshold,
    localOutbox,
    localVersion,
    localWriter,
    organizationId,
    reloadVersion,
    withCover,
  ]);

  const loadMore = useCallback(() => {
    if (!canLoadMoreStock(state, listKey) || state.nextCursor === null) {
      return;
    }
    const cursor = state.nextCursor;
    latest.current += 1;
    const request = latest.current;
    setState((current) => stockMoreStarted(current, listKey));
    readWithRetry(
      (signal) =>
        orpcClient.inventory.listBalances(
          stockListRequest(organizationId, effective, cursor, withCover),
          { signal }
        ),
      { isCurrent: () => request === latest.current }
    )
      .then((page) => {
        if (request === latest.current) {
          setState((current) => stockMoreLoaded(current, page));
        }
      })
      .catch((error: unknown) => {
        if (request === latest.current) {
          setState((current) => stockMoreFailed(current, error));
        }
      });
  }, [effective, listKey, organizationId, state, withCover]);

  const reload = useCallback(
    () =>
      new Promise<boolean>((settle) => {
        waiters.current.push({ armed: false, organizationId, settle });
        setReloadVersion((version) => version + 1);
      }),
    [organizationId]
  );
  const setFilters = useCallback(
    (changes: Partial<StockFilters>) =>
      setFiltersState((current) => ({ ...current, ...changes })),
    []
  );
  const applyBalance = useCallback(
    (balance: InventoryBalanceReadModel, updatedAt: string | null) =>
      setState((current) => stockBalanceUpdated(current, balance, updatedAt)),
    []
  );

  return {
    applyBalance,
    filters,
    listKey,
    loadMore,
    reload,
    setFilters,
    state,
  };
}
