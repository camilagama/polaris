import { Block } from "@/ui/block";
import { Skeleton } from "@/ui/skeleton";

interface LoadingBlockProps {
  label: string;
  rows?: number;
}

/** A card that waits for a read: skeleton rows for the eye, and the line that says it only for the screen reader. */
function LoadingBlock({ label, rows = 3 }: LoadingBlockProps) {
  return (
    <Block aria-busy="true" role="status" variant="plain">
      <p className="sr-only">{label}</p>
      {Array.from({ length: rows }, (_, row) => (
        <div aria-hidden="true" className="grid gap-1.5" key={row}>
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
    </Block>
  );
}

export { LoadingBlock };
