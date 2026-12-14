import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface Fact {
  content: ReactNode;
  key: string;
}

interface FactLineProps {
  facts: readonly Fact[];
  /** Below 640 px the facts stack, one per line, with no dot between them. */
  stackBelowSm?: boolean;
}

/**
 * The facts of a support line, with a "·" between them. The dot lives in the left padding of the fact that follows and
 * the row is pulled 0.75rem past the clip of the line: when that fact wraps to the start of a line its dot falls outside
 * the box and is cut, so a dot never begins or ends a line. The caller's paragraph must clip (`overflow-hidden`).
 */
export function FactLine({ facts, stackBelowSm = false }: FactLineProps) {
  return (
    <span
      className={
        stackBelowSm
          ? "flex flex-col sm:-ml-3 sm:flex-row sm:flex-wrap"
          : "-ml-3 flex flex-wrap"
      }
    >
      {facts.map(({ key, content }, index) => (
        <Fragment key={key}>
          {index > 0 ? " " : null}
          <span
            className={cn(
              index > 0 || !stackBelowSm ? "relative" : null,
              stackBelowSm ? "sm:pl-3" : "pl-3"
            )}
          >
            {index > 0 ? (
              <>
                <span
                  className={cn(
                    "absolute left-0 w-3 text-center",
                    stackBelowSm && "max-sm:hidden"
                  )}
                >
                  ·
                </span>{" "}
              </>
            ) : null}
            {content}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
