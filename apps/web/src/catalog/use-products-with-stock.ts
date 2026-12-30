import type { ProductReadModel } from "@polaris/contracts";
import { useEffect, useState } from "react";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";

/** The largest page the contract gives. */
const PAGE_SIZE = 100;

/** Every variant that has stock, one page after the other: a product in none of them has none. */
async function readProductsWithStock(
  organizationId: string,
  isCurrent: () => boolean
): Promise<ReadonlySet<string>> {
  const found = new Set<string>();
  let cursor: string | null = null;
  do {
    const from: { cursor?: string } = cursor === null ? {} : { cursor };
    // biome-ignore lint/performance/noAwaitInLoops: each page's cursor comes from the answer of the one before
    const answer = await readWithRetry(
      (signal) =>
        orpcClient.inventory.listBalances(
          { ...from, limit: PAGE_SIZE, organizationId, stock: "with_stock" },
          { signal }
        ),
      { isCurrent }
    );
    for (const entry of answer.entries) {
      found.add(entry.productId);
    }
    cursor = answer.nextCursor;
  } while (cursor !== null && isCurrent());
  return found;
}

/**
 * The products with stock in at least one variant, or null while that is not known: still reading, a page failed or
 * there is nothing to ask about. Reading the list again drops the answer and cancels the read, and so does leaving
 * the screen.
 */
export function useProductsWithStock(
  organizationId: string,
  loaded: { products: readonly ProductReadModel[] } | null,
  reading: boolean
): ReadonlySet<string> | null {
  const [withStock, setWithStock] = useState<ReadonlySet<string> | null>(null);
  const products = reading ? null : (loaded?.products ?? null);
  useEffect(() => {
    if (products === null || products.length === 0) {
      return;
    }
    let current = true;
    readProductsWithStock(organizationId, () => current).then(
      (found) => {
        if (current) {
          setWithStock(found);
        }
      },
      // a failed read says nothing: the screen stays as it is without this fact
      () => undefined
    );
    return () => {
      current = false;
      setWithStock(null);
    };
  }, [organizationId, products]);
  return withStock;
}
