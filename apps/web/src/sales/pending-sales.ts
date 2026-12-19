import { useEffect, useState } from "react";
import { PENDING_SEND_TEXT, SENDING_TEXT } from "../lib/send-state-text";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import type { PendingSale } from "../offline/sale-confirm";
import { pendingSales } from "../offline/sale-confirm";

export const pendingStateLabels: Record<PendingSale["state"], string> = {
  needs_attention: "Precisa de ação",
  pending: PENDING_SEND_TEXT,
  rejected: "Recusada pelo Polaris",
  syncing: SENDING_TEXT,
};

/** The sales this device still holds for the server, read again after any sync or change. */
export function usePendingSales(
  workspace: LocalWorkspace | null
): PendingSale[] {
  const [sales, setSales] = useState<PendingSale[]>([]);
  const outbox = workspace?.stores.outbox;
  const dataVersion = workspace?.dataVersion ?? 0;

  useEffect(() => {
    if (!outbox) {
      setSales([]);
      return;
    }
    let current = true;
    // dataVersion re-reads the queue after any sync or change
    pendingSales(outbox)
      .then((found) => {
        if (current && dataVersion >= 0) {
          setSales(found);
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [outbox, dataVersion]);
  return sales;
}
