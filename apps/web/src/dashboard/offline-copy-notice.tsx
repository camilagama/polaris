import type { FocusEventHandler } from "react";
import { ResultAlert } from "@/ui/result-notice";
import { StaleCopyNotice } from "../app-shell/read-wait";
import { copyShownText } from "../lib/read-wait-text";
import { useStoreToday } from "../lib/use-store-today";
import { offlineCopyNotice } from "./dashboard-model";

interface OfflineCopyNoticeProps {
  /** When the server read the figures on screen (`generatedAt`). */
  generatedAt: string;
  /**
   * The tab has a connection, and every try of the read failed (paliativo dos 1102): "Não foi possível atualizar
   * agora", with what the copy shows and "Tentar novamente".
   */
  online?:
    | {
        busy?: boolean | undefined;
        onBlur?: FocusEventHandler<HTMLButtonElement> | undefined;
        onFocus?: FocusEventHandler<HTMLButtonElement> | undefined;
        onRetry: () => void;
      }
    | undefined;
  timezone: string | null;
  /** Changes kept on this device that are not in the figures. */
  waitingChanges: number;
}

/**
 * Shown when the figures are this device's copy of the last confirmed result
 * because the server could not answer. It says how old they are and that work
 * done since, or not yet sent from this device, is not in them: pending work is
 * only ever mentioned here, never added to the numbers.
 */
export function OfflineCopyNotice({
  generatedAt,
  online,
  timezone,
  waitingChanges,
}: OfflineCopyNoticeProps) {
  // Only the turn of the store's day redraws; the clock is read at that render.
  useStoreToday(timezone);
  const { pending, summary } = offlineCopyNotice(
    generatedAt,
    timezone,
    waitingChanges
  );
  if (online) {
    return (
      <StaleCopyNotice
        busy={online.busy}
        onBlur={online.onBlur}
        onFocus={online.onFocus}
        onRetry={online.onRetry}
        shown={copyShownText(generatedAt, timezone, new Date())}
      >
        {pending ? <p>{pending}</p> : null}
      </StaleCopyNotice>
    );
  }
  return (
    <ResultAlert title="Sem contato com o Polaris." tone="offline">
      <p>{summary}</p>
      {pending ? <p>{pending}</p> : null}
    </ResultAlert>
  );
}
