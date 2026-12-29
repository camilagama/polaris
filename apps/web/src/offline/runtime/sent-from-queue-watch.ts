import { createElement, type ReactNode, useCallback, useMemo } from "react";
import { useOrganizationLoad } from "../../lib/current-organization";
import { browserStorage } from "../../lib/current-organization-model";
import { calendarDayInTimezone } from "../../lib/dates";
import { markPeriodSummaryStale } from "../../lib/period-summary-stale";
import { markSentFromQueue } from "../../lib/sent-from-queue";
import type { OutboxCommand } from "../outbox/command";
import type { Outbox } from "../outbox/outbox";
import { useOfflineRuntime, useRuntimeSnapshot } from "./runtime-context";
import { useLocalWorkspace } from "./use-local-workspace";
import { useReadAgainAfterSend } from "./use-read-again-after-send";

interface KeptCommand {
  commandId: string;
  /** When the sale was made; null for what only moves stock, which the results do not add up. */
  soldAt: string | null;
  /** Refused as last seen: leaving the queue from here is a discard, not a send. */
  wasRefused: boolean;
}

/** A stock command, or a product registered with its opening stock. */
function movesStock({ payload, type }: OutboxCommand): boolean {
  return (
    type.startsWith("stock.") ||
    (type === "product.create" &&
      Boolean((payload as { initialStock: unknown }).initialStock))
  );
}

async function keptSalesAndStock(outbox: Outbox): Promise<KeptCommand[]> {
  const { commands } = await outbox.snapshot();
  return commands.flatMap((command) => {
    const sale = command.type === "sale.confirm";
    if (!(sale || movesStock(command))) {
      return [];
    }
    return [
      {
        commandId: command.commandId,
        soldAt: sale
          ? (command.payload as { occurredAt: string }).occurredAt
          : null,
        wasRefused: command.status === "rejected",
      },
    ];
  });
}

function StoreQueueWatch({
  organizationId,
  timezone,
}: {
  organizationId: string;
  timezone: string;
}): null {
  const workspace = useLocalWorkspace(organizationId);
  // a resubmit from Pendências and the end of a push only count the queue again: each new count is a new look at it
  const counts = useRuntimeSnapshot()?.counts;
  const watched = useMemo(
    () => workspace && { ...workspace, counts },
    [counts, workspace]
  );
  const tell = useCallback(
    (left: KeptCommand[]) => {
      const accepted = left.filter((command) => !command.wasRefused);
      if (accepted.length === 0) {
        return;
      }
      const [firstSaleDay] = accepted
        .flatMap(({ soldAt }) =>
          soldAt ? [calendarDayInTimezone(new Date(soldAt), timezone)] : []
        )
        .sort();
      if (!firstSaleDay) {
        markSentFromQueue();
        return;
      }
      // loaded on demand: the Início's copy and its models stay out of the chunk of the shell. The copy is taken back
      // before the screens are told, so what the Início reads next is not dropped by it.
      import("../../home/previous-window-copy")
        .then(({ invalidatePreviousWindow }) =>
          invalidatePreviousWindow(
            browserStorage(),
            organizationId,
            firstSaleDay
          )
        )
        .catch(() => undefined)
        .finally(() => {
          markPeriodSummaryStale();
          markSentFromQueue();
        });
    },
    [organizationId, timezone]
  );
  useReadAgainAfterSend(watched, keptSalesAndStock, tell);
  return null;
}

function OpenStoreWatch(): ReactNode {
  const { load } = useOrganizationLoad();
  return load.status === "ready"
    ? createElement(StoreQueueWatch, {
        organizationId: load.current.id,
        timezone: load.current.timezone,
      })
    : null;
}

/**
 * Mounted beside the store's runtime, so a send is seen whichever screen is in front: the Início and the Resultado are
 * told to read again, and the Início's copy of the days before the month is taken back when a sale may be in them.
 * With no runtime there is no queue to watch.
 */
export function SentFromQueueWatch(): ReactNode {
  return useOfflineRuntime() ? createElement(OpenStoreWatch) : null;
}
