import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { Block } from "@/ui/block";
import { RowSkeleton, Skeleton } from "@/ui/skeleton";

export const LOADING_ANNOUNCE_DELAY_MS = 300;

interface PageLoadingProps {
  /** `false` when another live region already speaks this wait: no `role="status"`, the line is only readable. */
  announce?: boolean;
  /** Outside the shell: the color of the page, so there is no white flash in the dark theme. */
  fullPage?: boolean;
  /** What is going on; read by the screen reader; drawn only when there is no skeleton. */
  label?: string;
  /** Without the drawing of the page: for a status that is not a wait ("not available on this device"). */
  skeleton?: boolean;
}

const ROWS = [0, 1, 2];

/**
 * "Carregando…" of a screen (v5.1): the line that says it, for the screen reader only, and the skeleton of a page
 * (a heading and a card with three rows) as the picture. The skeleton is drawing only: the status is the line. The
 * card is the `Block` of the screens that arrive, so the skeleton follows it when the card changes.
 *
 * ACESS-STATUS-NASCE: a live region that is born with its text is not spoken by TalkBack, which only reports changes
 * to a region already in the accessibility tree. So the region is born empty and receives the line after
 * `LOADING_ANNOUNCE_DELAY_MS`; a wait that ends sooner says nothing, and the end of the wait is not announced (the
 * title of the screen that arrives is). Without the skeleton the line is the visible content, and with
 * `announce={false}` it is not a live region: both put the text in at once.
 */
export function PageLoading({
  announce = true,
  fullPage = false,
  label = "Carregando…",
  skeleton = true,
}: PageLoadingProps) {
  const deferred = announce && skeleton;
  const [spoken, setSpoken] = useState(false);

  useEffect(() => {
    if (!deferred) {
      return;
    }
    const timer = setTimeout(() => setSpoken(true), LOADING_ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [deferred]);

  const showLabel = !deferred || spoken;

  return (
    <div
      className={cn(
        "grid content-start gap-4",
        fullPage ? "min-h-dvh bg-background p-(--gutter)" : "py-2"
      )}
      role={announce ? "status" : undefined}
    >
      <p className={skeleton ? "sr-only" : "text-muted-foreground"}>
        {showLabel ? label : null}
      </p>
      {skeleton ? (
        <div aria-hidden="true" className="grid gap-4">
          <Skeleton className="h-6 w-40" />
          <Block variant="plain">
            {ROWS.map((row) => (
              <RowSkeleton key={row} />
            ))}
          </Block>
        </div>
      ) : null}
    </div>
  );
}
