import { cn } from "@/lib/utils";
import { Block } from "@/ui/block";
import { Skeleton } from "@/ui/skeleton";

interface PageLoadingProps {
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
 */
export function PageLoading({
  fullPage = false,
  label = "Carregando…",
  skeleton = true,
}: PageLoadingProps) {
  return (
    <div
      className={cn(
        "grid content-start gap-4",
        fullPage ? "min-h-dvh bg-background p-(--gutter)" : "py-2"
      )}
      role="status"
    >
      <p className={skeleton ? "sr-only" : "text-muted-foreground"}>{label}</p>
      {skeleton ? (
        <div aria-hidden="true" className="grid gap-4">
          <Skeleton className="h-6 w-40" />
          <Block variant="plain">
            {ROWS.map((row) => (
              <div className="flex items-center gap-3" key={row}>
                <Skeleton className="size-9 shrink-0 rounded-full" />
                <div className="grid flex-1 gap-1.5">
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </Block>
        </div>
      ) : null}
    </div>
  );
}
