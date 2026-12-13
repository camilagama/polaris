import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import { STALE_COPY_TITLE } from "../lib/read-wait-text";
import { RetryButton } from "@/ui/retry-button";

/**
 * Every try of a read failed with a connection, and the screen has a copy of it: the copy stays, with what it shows
 * (`shown`) and "Tentar novamente". `children`: what else the screen says about the copy (work still on the device).
 */
export function StaleCopyNotice({
  children,
  onRetry,
  shown,
}: {
  children?: ReactNode;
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
        <RetryButton className="mt-1.5" onClick={onRetry} />
      </AlertDescription>
    </Alert>
  );
}
