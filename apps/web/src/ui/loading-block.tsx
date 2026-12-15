import { cn } from "@/lib/utils";
import { Block } from "@/ui/block";
import { Skeleton } from "@/ui/skeleton";
import { SlowReadNote } from "@/ui/slow-read-note";
import { SUPPORT_CLASS } from "@/ui/title-class";

interface LoadingBlockProps {
  /** Width of the screen the card stands in for, so the card and the content that replaces it have the same one. */
  className?: string;
  label: string;
  rows?: number;
}

/**
 * A card that waits for a read: skeleton rows for the eye, and the line that says it only for the screen reader. Under
 * the rows sits one support line, always there and empty until the read is slow, so the card has the same height
 * before and after "Demorando mais que o normal…"; the card is already the status, so the note does not announce.
 * The negative margin takes back the `gap-(--card-spacing)` that `Block` puts above the line (`ui/block.tsx`) except 6 px
 * (`0.375rem`, the `gap-1.5` of the skeleton bars), so the phrase does not touch the last bar.
 */
function LoadingBlock({ className, label, rows = 3 }: LoadingBlockProps) {
  return (
    <Block aria-busy="true" className={className} role="status" variant="plain">
      <p className="sr-only">{label}</p>
      {Array.from({ length: rows }, (_, row) => (
        <div aria-hidden="true" className="grid gap-1.5" key={row}>
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
      <div
        className={cn(
          SUPPORT_CLASS,
          "-mt-[calc(var(--card-spacing)-0.375rem)] min-h-4.5"
        )}
        data-slot="slow-read-line"
      >
        <SlowReadNote announce={false} />
      </div>
    </Block>
  );
}

export { LoadingBlock };
