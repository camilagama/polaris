import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import type { FocusEventHandler, ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import { STALE_COPY_TITLE } from "../lib/read-wait-text";
import { RetryButton } from "@/ui/retry-button";

/**
 * Every try of a read failed with a connection, and the screen has a copy of it: the copy stays, with what it shows
 * (`shown`) and "Tentar novamente". `children`: what else the screen says about the copy (work still on the device).
 */
export function StaleCopyNotice({
  busy,
  children,
  onBlur,
  onFocus,
  onRetry,
  shown,
}: {
  /** The read the button asks for is under way: the button is marked off but is not `disabled`, so it keeps the focus the touch gave it, and a second touch does not start another read. */
  busy?: boolean | undefined;
  children?: ReactNode;
  /** With `onFocus`, lets the screen send the focus somewhere when the button leaves with it. */
  onBlur?: FocusEventHandler<HTMLButtonElement> | undefined;
  onFocus?: FocusEventHandler<HTMLButtonElement> | undefined;
  onRetry: () => void;
  shown: string;
}) {
  return (
    <Alert variant="warning">
      <TriangleAlertIcon aria-hidden="true" />
      <AlertTitle>{STALE_COPY_TITLE}</AlertTitle>
      <AlertDescription>
        <p>{shown}</p>
        {children}
        <RetryButton
          className="mt-1.5"
          aria-disabled={busy ? true : undefined}
          onBlur={onBlur}
          onClick={busy ? undefined : onRetry}
          onFocus={onFocus}
        />
      </AlertDescription>
    </Alert>
  );
}
