import {
  MASKED_DOTS,
  MASKED_MONEY,
  MASKED_SPOKEN,
  useHiddenValues,
} from "@/lib/hidden-values";
import { cn } from "@/lib/utils";
import {
  decimalCommaPullEm,
  OPENING_COMMA_PULL_CLASS,
  TightDecimal,
} from "./figure";

/**
 * The one component that writes an amount in reais: it decides the "R$", the cents and the mask, so that hiding the
 * values changes the words and nothing about the type. The size is one of the four `text-value-*` of the scale; with
 * no size the amount takes the size of the line it is in (running text, a card that sets its own size). Every amount
 * but the `inline` one, of any size and with none, is set in Geist Mono, whose digits all advance the same, so the
 * figure does not change width when its digits change and a column of amounts reads down its decimals.
 *
 * `inline` is the amount inside a sentence ("Meta batida: R$ 1.620,00 de R$ 1.500,00"): Geist with `tabular-nums`,
 * the face of the words around it, because the mono advance opens a hole before and after each amount in running text.
 * It takes no size and never splits the "R$"; the weight is the caller's.
 */
type MoneySize = "sm" | "md" | "lg" | "xl";

const SIZE_CLASS: Record<MoneySize, string> = {
  lg: "text-value-lg",
  md: "text-value-md",
  sm: "text-value-sm",
  xl: "text-value-xl",
};

const MONO_CLASS = "font-mono tabular-nums";
const INLINE_CLASS = "tabular-nums";
/** The mono advance (0.6 em) leaves a hole after "R$" and between digits: the space of an unsplit amount closes to a thin one (0.25 em) and the digits come in by `tracking-tight`. */
const MONO_TIGHT_CLASS = "tracking-tight [word-spacing:-0.35em]";

/** What Geist Mono advances per character, in em: the same for every glyph the figure writes (measured at 1000 px: 600). */
export const MONO_ADVANCE_EM = 0.6;
/** The "R$" and the cents of a split amount, in em of the figure: the two classes below say it, and `money.test.tsx` holds them together. */
const CURRENCY_EM = 0.56;
const CENTS_EM = 0.72;

/** "−R$ 1.234,56" into its sign, its whole part and its cents ("R$ 1.234,56" has the sign empty). */
const AMOUNT = /^([-+−]?)R\$\s?([\d.]+)(,\d{2})$/;

/* the "R$" is a size smaller than the number and the cents one step under it, in the color of the number */
const CURRENCY_CLASS = "font-medium text-[0.56em] tracking-normal";
const CENTS_CLASS = `text-[0.72em] ${OPENING_COMMA_PULL_CLASS}`;

/** What the mask takes at the size of its box, in em: the small "R$ " and the dots at the size of the figure. */
export function maskedAmountWidthEm(): number {
  return ("R$ ".length * CURRENCY_EM + MASKED_DOTS.length) * MONO_ADVANCE_EM;
}

/** A text written whole in Geist Mono ("R$ 1.234,56" with no split, "12 un."), in em of its size. */
export function monoWidthEm(text: string): number {
  return Number((text.length * MONO_ADVANCE_EM).toFixed(3));
}

/** "R$ 99.640,35" at the size of its box, in em: the width a split amount takes in Geist Mono, the "R$" and the cents being smaller. */
export function splitAmountWidthEm(text: string): number {
  const parts = AMOUNT.exec(text);
  if (!parts) {
    return text.length * MONO_ADVANCE_EM;
  }
  const [, sign = "", whole = "", cents = ""] = parts;
  const characters =
    sign.length +
    whole.length +
    "R$ ".length * CURRENCY_EM +
    cents.length * CENTS_EM;
  return characters * MONO_ADVANCE_EM - decimalCommaPullEm(cents, CENTS_EM);
}

interface MoneyProps {
  className?: string | undefined;
  /** The amount inside a sentence: the face of the words, with `tabular-nums` (see above). */
  inline?: boolean | undefined;
  size?: MoneySize | undefined;
  /** Writes the "R$" apart from the number: the default for `lg` and `xl`, where a "R$" at the size of the number is too big. */
  split?: boolean | undefined;
  /** As `formatBrlAmount` writes it ("R$ 1.234,56"); null is an amount nobody knows, "—". */
  text: string | null;
}

export function Money({
  className,
  inline = false,
  size: sizeAsked,
  split: splitAsked,
  text,
}: MoneyProps) {
  const [hidden] = useHiddenValues();
  const size = inline ? undefined : sizeAsked;
  const split = inline
    ? false
    : (splitAsked ?? (size === "lg" || size === "xl"));
  const displayed = size === "lg" || size === "xl";
  const sized = cn(
    "whitespace-nowrap",
    inline ? INLINE_CLASS : MONO_CLASS,
    !(inline || split || displayed) && MONO_TIGHT_CLASS,
    size && SIZE_CLASS[size],
    className,
    displayed && "tracking-normal"
  );
  const marker = size || split ? "" : undefined;
  if (text === null) {
    return (
      <>
        <span aria-hidden="true" className={sized} data-money={marker}>
          —
        </span>
        <span className="sr-only">sem valor</span>
      </>
    );
  }
  if (hidden) {
    return (
      <>
        <span
          aria-hidden="true"
          className={sized}
          data-masked-money=""
          data-money={marker}
        >
          {split ? (
            <>
              <span className={CURRENCY_CLASS} data-money-currency="">
                R${" "}
              </span>
              <span data-money-number="">{MASKED_DOTS}</span>
            </>
          ) : (
            MASKED_MONEY
          )}
        </span>
        <span className="sr-only">{MASKED_SPOKEN}</span>
      </>
    );
  }
  const parts = split ? AMOUNT.exec(text) : null;
  if (!parts) {
    return (
      <span className={sized} data-money={marker}>
        {text}
      </span>
    );
  }
  return (
    <span className={sized} data-money={marker}>
      {parts[1]}
      {/* the space is inside the small part: "R$ 90,00" is one text for a screen reader and a search */}
      <span className={CURRENCY_CLASS} data-money-currency="">
        R${" "}
      </span>
      <span data-money-number="">{parts[2]}</span>
      {/* the split form is the display form (lg, xl and the hero of a card): the list sizes do not split unless asked (`split`, the highlighted number of a block), and keep the full advance of the comma */}
      <span className={CENTS_CLASS} data-money-cents="">
        <TightDecimal opening text={parts[3] ?? ""} />
      </span>
    </span>
  );
}
