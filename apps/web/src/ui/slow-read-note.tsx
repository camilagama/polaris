import { useEffect, useState } from "react";
import { SLOW_READ_TEXT } from "@/lib/read-wait-text";

/** After this, a read still going is said on the screen (the tries of a read may take ~6 s more). */
const SLOW_READ_MS = 3000;

/**
 * "Demorando mais que o normal…" with the skeleton of a read that takes long, rendered while the skeleton is (a span,
 * so it fits in a line of text that is already there): empty
 * for the first ~3 s, then the line. A status (the region is there from the start, so the line is announced) with no
 * button: the tries go on by themselves.
 */
function SlowReadNote({
  announce = true,
  className,
}: {
  /** False inside a region that is already a status: the line is announced by it, not twice. */
  announce?: boolean;
  className?: string;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_READ_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <span className={className} role={announce ? "status" : undefined}>
      {slow ? SLOW_READ_TEXT : null}
    </span>
  );
}

export { SlowReadNote };
