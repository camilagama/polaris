import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { plainReadErrorMessage } from "../lib/rpc-error";
import {
  type PendingProduct,
  pendingProducts,
} from "../offline/product-create";
import { listLocalCategories, listLocalProducts } from "./local-products";
import type { Workspace } from "./product-commands";
import { productErrorMessage } from "./product-errors";
import type { ProductListStatus } from "./product-list";

interface RereadWaiter {
  armed: boolean;
  settle: (read: boolean) => void;
}

/**
 * The products and the categories of the screen, for one status. With the offline runtime ready they come from
 * this device and are read again whenever the runtime says the local rows may have changed; without it, from the
 * server. `refresh` shows a change that was just made.
 */
export function useProductsData(
  workspace: Workspace,
  organizationId: string,
  status: ProductListStatus
) {
  const [syncStates, setSyncStates] = useState<
    ReadonlyMap<string, PendingProduct>
  >(new Map());
  const [products, setProducts] = useState<ProductReadModel[]>([]);
  const [categories, setCategories] = useState<CategoryReadModel[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  // the first read is the loading state: an empty list before it would invite a first product that exists
  const [isLoading, setIsLoading] = useState(true);

  // a read answers only for the requests made before it started: one already in the air when `refresh` was called may
  // have read the list before the change
  const rereadWaiters = useRef<RereadWaiter[]>([]);
  const armRereads = useCallback(() => {
    for (const waiter of rereadWaiters.current) {
      waiter.armed = true;
    }
  }, []);
  const settleRereads = useCallback((read: boolean, everyone = false) => {
    const waiting: RereadWaiter[] = [];
    for (const waiter of rereadWaiters.current.splice(0)) {
      if (everyone || waiter.armed) {
        waiter.settle(read);
      } else {
        waiting.push(waiter);
      }
    }
    rereadWaiters.current.push(...waiting);
  }, []);
  useEffect(() => () => settleRereads(false, true), [settleRereads]);

  const usesLocalRows = workspace !== null;
  useEffect(() => {
    if (usesLocalRows) {
      settleRereads(false, true);
      return;
    }
    let current = true;
    armRereads();
    setIsLoading(true);
    // a new try shows the loading again instead of the old message
    setLoadError(null);
    Promise.all([
      readWithRetry(
        (signal) =>
          orpcClient.product.list(
            { organizationId, status, withVariants: true },
            { signal }
          ),
        { isCurrent: () => current }
      ),
      readWithRetry(
        (signal) =>
          orpcClient.category.list(
            { organizationId, status: "all" },
            { signal }
          ),
        { isCurrent: () => current }
      ),
    ])
      .then(([productResult, categoryResult]) => {
        if (current) {
          setProducts(productResult.products);
          setCategories(categoryResult.categories);
          setLoadError(null);
          settleRereads(true);
        }
      })
      .catch((cause: unknown) => {
        if (current) {
          setLoadError(productErrorMessage(cause));
          settleRereads(false);
        }
      })
      .finally(() => {
        if (current) {
          setIsLoading(false);
        }
      });

    return () => {
      current = false;
    };
  }, [
    armRereads,
    organizationId,
    refreshVersion,
    settleRereads,
    status,
    usesLocalRows,
  ]);

  useEffect(() => {
    if (!workspace) {
      return;
    }
    let current = true;
    const { outbox, writer } = workspace.stores;
    Promise.all([
      writer.rows("products"),
      writer.rows("categories"),
      writer.rows("variants"),
      pendingProducts(outbox),
    ])
      .then(([productRows, categoryRows, variantRows, pending]) => {
        if (!current) {
          return;
        }
        setProducts(
          listLocalProducts(productRows, organizationId, status, variantRows)
        );
        setCategories(listLocalCategories(categoryRows, organizationId));
        setSyncStates(new Map(pending.map((item) => [item.productId, item])));
        setLoadError(null);
        setIsLoading(false);
      })
      .catch(() => {
        if (current) {
          // an aborted IndexedDB read looks like a lost connection to `readErrorMessage`
          setLoadError(plainReadErrorMessage("os produtos"));
          setIsLoading(false);
        }
      });
    return () => {
      current = false;
    };
  }, [workspace, organizationId, status]);

  /**
   * Shows the change: the local rows are read again, or the server's list is. The answer says whether a server read that
   * started after the call finished; the local read is not waited for, so it answers true.
   */
  const refresh = useCallback((): Promise<boolean> => {
    if (workspace) {
      workspace.runtime.refreshCounts().catch(() => undefined);
      workspace.runtime.localDataChanged();
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      rereadWaiters.current.push({ armed: false, settle: resolve });
      setRefreshVersion((version) => version + 1);
    });
  }, [workspace]);

  return {
    categories,
    isLoading,
    loadError,
    products,
    refresh,
    syncStates,
    takeCategories: setCategories,
  };
}
