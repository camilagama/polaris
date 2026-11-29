import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import type { ComponentProps } from "react";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { Alert, AlertDescription } from "./alert";
import { RetryButton } from "./retry-button";

interface ReadErrorNoticeProps
  extends Pick<ComponentProps<typeof RetryButton>, "onBlur" | "onFocus"> {
  busy?: boolean;
  message: string;
  onRetry: () => void;
  tone?: "destructive" | "warning";
}

/**
 * The notice that says a read failed: the sentence, and "Tentar novamente" under it. `destructive` is for the screen
 * that stayed without the data (the circle); `warning` is for the screen that still shows the old data and only the
 * refresh failed (the triangle). An error never wears the triangle (`scripts/alert-icon.test.ts`).
 */
export function ReadErrorNotice({
  busy,
  message,
  onBlur,
  onFocus,
  onRetry,
  tone = "destructive",
}: ReadErrorNoticeProps) {
  const Icon = tone === "warning" ? TriangleAlertIcon : CircleAlertIcon;
  return (
    <Alert variant={tone}>
      <Icon aria-hidden="true" />
      <AlertDescription className="grid justify-items-start gap-2">
        {withoutRetryAsk(message)}
        <RetryButton
          disabled={busy}
          onBlur={onBlur}
          onClick={onRetry}
          onFocus={onFocus}
        />
      </AlertDescription>
    </Alert>
  );
}
