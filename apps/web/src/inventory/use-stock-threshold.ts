import type { StockSettingsReadModel } from "@polaris/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { browserStorage } from "../lib/current-organization-model";
import type { LowStockThreshold } from "../lib/low-stock";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import {
  readStockSettingsCache,
  writeStockSettingsCache,
} from "../lib/stock-settings-cache";
import type { StockFilters } from "./stock-list-model";

export interface StockThresholdView {
  /** The limit of Baixo; null while the warning is off and while the device has not read it. */
  lowStockThreshold: LowStockThreshold;
  /** The server or this device's copy answered, so a null above means the warning is off. */
  read: boolean;
  /** The server has answered (or there is no connection to wait for): the limit is not a copy that may be old. */
  settled: boolean;
}

interface Fetched {
  organizationId: string;
  settings: StockSettingsReadModel;
}

/**
 * The limit of the stock warning for the Estoque. It opens with the copy this device holds (what Configurações or a
 * previous visit left) and, with a connection, reads the server and keeps the answer as the new copy. Without a
 * connection, or when the read fails, the copy stays; with no copy the screen shows no Baixo.
 */
export function useStockThreshold(
  organizationId: string,
  enabled: boolean
): StockThresholdView {
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const copy = useMemo(
    () => readStockSettingsCache(browserStorage(), organizationId),
    [organizationId]
  );
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let current = true;
    readWithRetry(
      (signal) => orpcClient.stockSettings.get({ organizationId }, { signal }),
      { isCurrent: () => current }
    )
      .then((answer) => {
        if (current) {
          writeStockSettingsCache(browserStorage(), organizationId, answer);
          setFetched({ organizationId, settings: answer });
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [enabled, organizationId]);
  const settings =
    fetched?.organizationId === organizationId ? fetched.settings : copy;
  return {
    lowStockThreshold: settings?.lowStockThreshold ?? null,
    read: settings !== null,
    settled: !enabled || fetched?.organizationId === organizationId,
  };
}

interface LowFilterFollowsLimit {
  filters: Pick<StockFilters, "stock" | "unknownCost">;
  /** The list opened already in Baixo (the limit was on the device) or as the person left it; otherwise an address that asked for Baixo waits for the server. */
  openedLow: boolean;
  setFilters: (changes: Partial<StockFilters>) => void;
  threshold: StockThresholdView;
}

/**
 * Keeps the Baixo filter honest with the limit: a link to the Baixo list that found no limit on the device applies
 * it once the server answers that the warning is on (only over an untouched list), and a Baixo filter already chosen
 * goes back to "Todas" when the answer is that the warning is off.
 */
export function useLowFilterFollowsLimit({
  filters,
  openedLow,
  setFilters,
  threshold: { lowStockThreshold, read, settled },
}: LowFilterFollowsLimit): void {
  const pending = useRef(
    !openedLow &&
      new URLSearchParams(window.location.search).get("filtro") ===
        "saldo-baixo"
  );
  useEffect(() => {
    if (read && lowStockThreshold === null && filters.stock === "low") {
      setFilters({ stock: "all" });
      return;
    }
    if (!(pending.current && settled)) {
      return;
    }
    pending.current = false;
    if (
      lowStockThreshold !== null &&
      filters.stock === "all" &&
      !filters.unknownCost
    ) {
      setFilters({ stock: "low" });
    }
  }, [
    filters.stock,
    filters.unknownCost,
    lowStockThreshold,
    read,
    setFilters,
    settled,
  ]);
}
