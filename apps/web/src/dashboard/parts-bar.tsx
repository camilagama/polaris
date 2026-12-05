import { Money } from "@polaris/domain/money/money";
import { useHiddenValues } from "@/lib/hidden-values";
import { cn } from "@/lib/utils";
import { Figure } from "@/ui/figure";
import { MoneyText } from "@/ui/hidden-values";
import { Skeleton } from "@/ui/skeleton";
import { formatBrlAmount } from "../lib/format";
import {
  EMPTY_VALUE,
  type PeriodChain,
  type PeriodQuality,
} from "./dashboard-model";
import { type CostPart, type CostPartId, costParts } from "./result-series";
import { SUPPORT_CLASS } from "@/ui/title-class";

/** The color of each part is a token of the chart palette: the cost of goods in ink, the fees in the mid grey, the expenses third. */
const PART_COLORS: Readonly<Record<CostPartId, string>> = {
  expenses: "bg-(--chart-2)",
  fees: "bg-(--chart-3)",
  goods: "bg-(--chart-5)",
};

/**
 * What the parts are divided by: the total with the refunds (negative parts) added back, so the positive parts share it
 * whole. Zero when there is no total to divide.
 */
function dividend(
  parts: readonly Pick<CostPart, "value">[],
  total: string | null
): bigint {
  if (total === null) {
    return 0n;
  }
  const refunded = parts.reduce<bigint>((sum, part) => {
    const minor = part.value === null ? 0n : Money.from(part.value).minorUnits;
    return minor < 0n ? sum - minor : sum;
  }, 0n);
  return Money.from(total).minorUnits + refunded;
}

/** The width of a part in the bar: its share of the cost, a refund drawing nothing. Only for the drawing; the value is written beside it. */
function share(
  value: string,
  parts: readonly Pick<CostPart, "value">[],
  total: string
): number {
  const whole = Number(dividend(parts, total));
  const minor = Number(Money.from(value).minorUnits);
  return whole > 0 && minor > 0 ? (minor / whole) * 100 : 0;
}

/**
 * The whole percent of each part in the cost, by the largest remainder so the shown percents add up to 100: each part
 * takes the floor of its share and the missing points go to the parts with the largest remainders (the earlier part on
 * a tie). A part with no known value has no percent, and with no total to divide (unknown or zero) no part has one.
 * A negative part (a refund) counts as 0% and its amount is added back to the total, so the others still share 100:
 * truncating a negative share toward zero would make the floors add up to more than 100.
 */
export function partPercents(
  parts: readonly Pick<CostPart, "value">[],
  total: string | null
): (number | null)[] {
  const whole = dividend(parts, total);
  if (whole <= 0n) {
    return parts.map(() => null);
  }
  const minors = parts.map((part) =>
    part.value === null ? null : Money.from(part.value).minorUnits
  );
  const shares = minors.map((minor) => {
    if (minor === null) {
      return null;
    }
    const scaled = (minor > 0n ? minor : 0n) * 100n;
    return { floor: scaled / whole, rest: scaled % whole };
  });
  const known = shares.flatMap((entry, index) =>
    entry === null ? [] : [{ index, rest: entry.rest }]
  );
  const missing = Math.max(
    0,
    Number(
      100n -
        known.reduce((sum, { index }) => sum + (shares[index]?.floor ?? 0n), 0n)
    )
  );
  const bumped = new Set(
    [...known]
      .sort((a, b) => {
        if (a.rest !== b.rest) {
          return a.rest > b.rest ? -1 : 1;
        }
        return a.index - b.index;
      })
      .slice(0, missing)
      .map(({ index }) => index)
  );
  return shares.map((entry, index) =>
    entry === null ? null : Number(entry.floor) + (bumped.has(index) ? 1 : 0)
  );
}

/** The percent of a part, in the figures of the value beside it; hidden with the values it would give away. */
function PartPercent({ percent }: { percent: number }) {
  const [hidden] = useHiddenValues();
  return hidden ? (
    <span aria-hidden="true" data-masked-percent="">
      ••%
    </span>
  ) : (
    <span data-part-percent="">{percent}%</span>
  );
}

const NO_COST_MARK = "sem custo conhecido";

/** A part that left an unknown input out: only an asterisk beside it, tied by the line under the list to the warning of the screen. */
function isIncompletePart(part: CostPart): boolean {
  return part.value !== null && part.incomplete;
}

/**
 * "Para onde vão os custos" (AC-12): the cost of goods, the fees and the expenses of the period as a bar and, under it,
 * the name, the value and the percent of each part in text. The parts add up to the cost of the period; a part with an
 * unknown input carries an asterisk and the bar never pretends to be whole. With no cost of the goods known there is no
 * total to divide: neither the bar nor its track is drawn, the goods read "—" and "sem custo conhecido", no part has a
 * percent, and a line says why.
 */
export function PartsBar({
  chain,
  quality,
}: {
  chain: PeriodChain;
  quality: PeriodQuality;
}) {
  const { parts, total } = costParts(chain, quality);
  const percents = partPercents(parts, total);
  return (
    <div className="grid gap-2">
      <p className="font-medium text-sm">Para onde vão os custos</p>
      {/* the legend below says every figure: the bar is a reinforcement */}
      {total === null ? null : (
        <div
          aria-hidden="true"
          className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full"
          data-parts-bar=""
        >
          {parts.map((part) => (
            <div
              // a refunded part draws nothing, and its gap goes with it
              className={cn(
                "min-w-0",
                PART_COLORS[part.id],
                share(part.value ?? "0", parts, total) === 0 && "hidden"
              )}
              key={part.id}
              style={{
                width: `${share(part.value ?? "0", parts, total)}%`,
              }}
            />
          ))}
        </div>
      )}
      <ul className="grid gap-y-1 text-sm sm:flex sm:flex-wrap sm:gap-x-4">
        {parts.map((part, index) => {
          const percent = percents[index];
          return (
            <li
              className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
              key={part.id}
            >
              <span
                aria-hidden="true"
                className={`size-2 shrink-0 rounded-full ${PART_COLORS[part.id]}`}
              />
              <span>{part.label}</span>
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>
              <span className="font-medium">
                {part.value === null ? (
                  <>
                    <span aria-hidden="true">{EMPTY_VALUE}</span>
                    <span className="sr-only">sem valor</span>
                  </>
                ) : (
                  <MoneyText text={formatBrlAmount(part.value)} />
                )}
              </span>
              {percent === null || percent === undefined ? null : (
                <>
                  <span aria-hidden="true" className="text-muted-foreground">
                    ·
                  </span>
                  <Figure className="text-muted-foreground">
                    <PartPercent percent={percent} />
                  </Figure>
                </>
              )}
              {part.value === null ? (
                <span className="text-warning text-xs">{NO_COST_MARK}</span>
              ) : null}
              {isIncompletePart(part) ? (
                <span className="text-warning text-xs">
                  <span aria-hidden="true">*</span>
                  <span className="sr-only">incompleto</span>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      {parts.some(isIncompletePart) ? (
        <p className={SUPPORT_CLASS}>
          * O que falta está no aviso de estimativa, acima.
        </p>
      ) : null}
      {total === null ? (
        <p className={SUPPORT_CLASS}>
          Sem o custo das mercadorias, a divisão dos custos não aparece.
        </p>
      ) : null}
    </div>
  );
}

const PART_NAMES: Readonly<Record<CostPartId, string>> = {
  expenses: "Despesas",
  fees: "Taxas",
  goods: "Mercadorias",
};

/** The block while the figures are read: the same rows, the names written and the figures in `Skeleton`, so it takes the height it will have. */
export function PartsBarSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-2">
      <p className="font-medium text-sm">Para onde vão os custos</p>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" />
      <ul className="grid gap-y-1 text-sm sm:flex sm:flex-wrap sm:gap-x-4">
        {(["goods", "fees", "expenses"] as const).map((id) => (
          <li
            className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
            key={id}
          >
            <span
              className={`size-2 shrink-0 rounded-full ${PART_COLORS[id]}`}
            />
            <span>{PART_NAMES[id]}</span>
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-4 w-8" />
          </li>
        ))}
      </ul>
    </div>
  );
}
