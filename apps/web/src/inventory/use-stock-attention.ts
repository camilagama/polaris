import { useEffect, useMemo, useRef, useState } from "react";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import {
  type StockAttention,
  type StockAttentionKind,
  type StockAttentionLink,
  stockAttentionLinks,
  stockAttentionRequest,
  variantCount,
} from "./stock-list-model";

export interface StockAttentionView {
  /** The counts came or the read failed: the strip has the height it will have. */
  answered?: true;
  links: StockAttentionLink[];
  unavailable: boolean;
}

/**
 * The links of "Precisa de ação" on the stock screen, from the store's counts (not the list's: its filters do not
 * change them). No links while unread and without a connection (the device does not hold the cost); a failed read
 * is `unavailable`, so the screen does not say nothing needs action without having read. `version` reads again after
 * a movement or a reload. The low balance is read only while the warning is on (`lowStockThreshold` not null) and
 * reads again when the limit changes: with it off, the strip asks the server nothing it did not ask before.
 */
export function useStockAttention(
  organizationId: string,
  enabled: boolean,
  version: number,
  lowStockThreshold: number | null = null
): StockAttentionView {
  const lowStockEnabled = lowStockThreshold !== null;
  const [attention, setAttention] = useState<StockAttention | "failed" | null>(
    null
  );
  const latest = useRef(0);
  useEffect(() => {
    latest.current += 1;
    const request = latest.current;
    if (!enabled) {
      setAttention(null);
      return;
    }
    // a new read drops the failure line: it must not stay over a screen that is reading again
    setAttention((previous) => (previous === "failed" ? null : previous));
    const isCurrent = () => request === latest.current;
    const read = (kind: StockAttentionKind) =>
      readWithRetry(
        (signal) =>
          orpcClient.inventory.listBalances(
            stockAttentionRequest(organizationId, kind),
            { signal }
          ),
        { isCurrent }
      );
    // Promise.all handles each rejection, so a failure meanwhile is not an unhandled rejection
    Promise.all([
      read("without-stock"),
      read("unknown-cost"),
      lowStockEnabled ? read("low-stock") : null,
    ])
      .then(([withoutStock, unknownCost, lowStock]) => {
        if (isCurrent()) {
          setAttention({
            ...(lowStock === null ? {} : { lowStock: variantCount(lowStock) }),
            unknownCost: variantCount(unknownCost),
            withoutStock: variantCount(withoutStock),
          });
        }
      })
      .catch(() => {
        if (isCurrent()) {
          setAttention("failed");
        }
      });
    return () => {
      latest.current += 1;
    };
  }, [enabled, lowStockThreshold, organizationId, version]);
  return useMemo(() => {
    if (attention === null) {
      return { links: [], unavailable: false };
    }
    if (attention === "failed") {
      return { answered: true as const, links: [], unavailable: true };
    }
    const { lowStock, ...rest } = attention;
    return {
      answered: true as const,
      links: stockAttentionLinks(
        lowStockEnabled && lowStock ? { ...rest, lowStock } : rest
      ),
      unavailable: false,
    };
  }, [attention, lowStockEnabled]);
}
