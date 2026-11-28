import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The one component that writes a number that is not an amount in reais (a quantity, a stock, a percent, a count, a
 * rate, a term in days): Geist Mono, whose digits all advance the same, with `tabular-nums`, so a column reads down its
 * digits. It takes the size of the line it is in. `align="end"` is for the cell of a column of figures; a number inside a
 * sentence ("3 vendas hoje") and a date, a time, a phone or a document stay in Geist and do not come through here.
 */
interface FigureProps {
  align?: "end" | "start" | undefined;
  children: ReactNode;
  className?: string | undefined;
}

export function Figure({ align = "start", children, className }: FigureProps) {
  return (
    <span
      className={cn(
        "whitespace-nowrap font-mono tabular-nums",
        align === "end" && "block text-right",
        className
      )}
      data-figure=""
    >
      {children}
    </span>
  );
}

/**
 * How much the decimal comma of a display figure is pulled in on each side, in em of the comma's own size. Geist Mono
 * gives the comma the advance of a digit (0.6 em) but its ink is 0.157 em wide, centred in it, so between two digits
 * the comma stands 0.255 em from each side (a digit to a digit is 0.068 em): "129 ,90". Pulling 0.15 em leaves about
 * 0.1 em on each side, a comma that belongs to the number. Lists (`sm` and `md`) keep the full advance: it lines the
 * decimals of a column up.
 *
 * The left pull is a negative margin and the right one a negative letter-spacing on the comma, so the box of the
 * comma stays inside the box of its parent (a margin on both sides would put it 0.15 em out of a parent that starts
 * with it, and the overflow guard of the screens reads that as a cut).
 */
export const DECIMAL_COMMA_PULL_EM = 0.15;

const COMMA_PULL_LEFT = "-ml-[0.15em]";
const COMMA_PULL_RIGHT = "[letter-spacing:-0.15em]";

/** What the pulled-in comma takes less than a full cell of the figure, in em of the figure, for a comma written at `commaEm` of it. */
export function decimalCommaPullEm(text: string, commaEm = 1): number {
  return text.includes(",") ? 2 * DECIMAL_COMMA_PULL_EM * commaEm : 0;
}

/** The class that pulls the left side of a figure whose text opens with the comma (the cents): the margin goes on the figure, not on the comma. */
export const OPENING_COMMA_PULL_CLASS = COMMA_PULL_LEFT;

/**
 * A figure of the display written with its decimal comma against the digits; the text a reader gets is the same.
 * `opening` is for a text that starts with the comma: its parent carries `OPENING_COMMA_PULL_CLASS`.
 */
export function TightDecimal({
  opening = false,
  text,
}: {
  opening?: boolean;
  text: string;
}) {
  const at = text.indexOf(",");
  if (at < 0) {
    return text;
  }
  return (
    <>
      {text.slice(0, at)}
      <span
        className={
          opening ? COMMA_PULL_RIGHT : `${COMMA_PULL_LEFT} ${COMMA_PULL_RIGHT}`
        }
        data-decimal-comma=""
      >
        ,
      </span>
      {text.slice(at + 1)}
    </>
  );
}
