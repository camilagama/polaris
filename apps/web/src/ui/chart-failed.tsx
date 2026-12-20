import { useConnectionOnline } from "@/lib/browser-connection";
import { useFocusTitleWhenGone } from "@/lib/use-focus-title-when-gone";
import {
  CHART_CONNECTION_BACK,
  useReconnectNotice,
} from "@/lib/use-reconnect-notice";
import { cn } from "@/lib/utils";
import { RetryButton } from "@/ui/retry-button";
import { SUPPORT_CLASS } from "@/ui/title-class";

/** Loading the page again is how the chart asks for its chunk once more: there is no state to keep on the address. */
function reloadPage() {
  window.location.reload();
}

interface ChartFailedNoteProps {
  failedText: string;
  offlineText: string;
}

/** What a chart says when its chunk does not open: the sentence for the connection that is on or off, and the retry only while it is on. */
export function ChartFailedNote({
  failedText,
  offlineText,
}: ChartFailedNoteProps) {
  const online = useConnectionOnline();
  const { onBlur, onFocus, title } =
    useFocusTitleWhenGone<HTMLParagraphElement>(online);
  const reconnected = useReconnectNotice(online, CHART_CONNECTION_BACK);
  return (
    <div className="grid justify-items-start gap-2">
      <p
        className={cn(SUPPORT_CLASS, "focus-ring text-pretty rounded-sm")}
        ref={title}
        tabIndex={-1}
      >
        {online ? failedText : offlineText}
      </p>
      {online ? (
        <RetryButton onBlur={onBlur} onClick={reloadPage} onFocus={onFocus} />
      ) : null}
      <p className="sr-only" role="status">
        {reconnected}
      </p>
    </div>
  );
}
