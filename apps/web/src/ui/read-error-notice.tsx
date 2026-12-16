import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import type { ComponentProps } from "react";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { Alert, AlertDescription } from "./alert";
import { RetryButton } from "./retry-button";

interface ReadErrorNoticeProps
  extends Pick<ComponentProps<typeof RetryButton>, "onBlur" | "onFocus"> {
  busy?: boolean | undefined;
  message: string;
  /** An `id` for the sentence alone (not the retry button), so a control the failure turned off can name it in `aria-describedby`. */
  messageId?: string;
  onRetry: () => void;
  tone?: "destructive" | "warning";
}

/**
 * The notice that says a read failed: the sentence, and "Tentar novamente" under it. `destructive` is for the screen
 * that stayed without the data (the circle); `warning` is for the screen that still shows the old data and only the
 * refresh failed (the triangle). An error never wears the triangle (`scripts/alert-icon.test.ts`).
 *
 * While `busy` the button is `aria-disabled`, never `disabled`: the browser drops the focus of a button that turns
 * `disabled`, and a read that fails again would bring the button back with the focus left on the body. It keeps the
 * focus and ignores the press.
 */
export function ReadErrorNotice({
  busy,
  message,
  messageId,
  onBlur,
  onFocus,
  onRetry,
  tone = "destructive",
}: ReadErrorNoticeProps) {
  const Icon = tone === "warning" ? TriangleAlertIcon : CircleAlertIcon;
  return (
    <Alert className="max-w-xl" variant={tone}>
      <Icon aria-hidden="true" />
      <AlertDescription stacked>
        {messageId ? (
          <span id={messageId}>{withoutRetryAsk(message)}</span>
        ) : (
          withoutRetryAsk(message)
        )}
        <RetryButton
          aria-disabled={busy || undefined}
          onBlur={onBlur}
          onClick={busy ? undefined : onRetry}
          onFocus={onFocus}
        />
      </AlertDescription>
    </Alert>
  );
}
