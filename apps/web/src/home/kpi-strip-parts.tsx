import { OnDemandSparkline } from "@/ui/charts/on-demand";
import type { KpiRange } from "@/ui/kpi-card";
import { NO_SALES_UNTIL_DAY } from "../dashboard/dashboard-model";
import { formatBrlAmount } from "../lib/format";
import { MASKED_SPOKEN, maskMoney } from "../lib/hidden-values";
import type { KpiReading } from "./home-kpis";

export const SPARK_HEIGHT = 36;

export type SparkColor =
  | "var(--chart-sales)"
  | "var(--chart-result)"
  | "var(--chart-ticket)"
  | "var(--destructive)";

/**
 * What the keyboard control says of a reading: "Até 17/10: R$ 1.926,30", with the amount hidden when asked. A day with
 * no sale yet in a period that has sales says so after the amount, in the words of the support line.
 */
export function spoken(
  prefix: string,
  reading: KpiReading,
  hidden: boolean
): string {
  const amount =
    reading.value === null ? "sem valor" : formatBrlAmount(reading.value);
  const noSales =
    reading.count === NO_SALES_UNTIL_DAY ? `. ${NO_SALES_UNTIL_DAY}` : "";
  const text = `${prefix}: ${amount}${noSales}`;
  return hidden ? maskMoney(text, MASKED_SPOKEN) : text;
}

/**
 * The keyboard control and the sparkline of the tiles of a KPI strip, with the day read shared by all of them. The line
 * of the result is red when the result up to today is below zero, and its domain follows the sign of its values.
 */
export function kpiStripParts({
  clear,
  hidden,
  index,
  last,
  onIndex,
  still,
  until,
}: {
  clear: () => void;
  hidden: boolean;
  index: number | null;
  last: number;
  onIndex: (index: number | null) => void;
  still: boolean;
  until: string;
}) {
  const range = (reading: KpiReading, label: string): KpiRange => ({
    label,
    max: last,
    onBlur: clear,
    onChange: onIndex,
    value: index ?? last,
    valueText: spoken(until, reading, hidden),
  });
  const spark = (
    values: number[],
    color: SparkColor,
    domain: "range" | "zero"
  ) => (
    <OnDemandSparkline
      color={color}
      domain={domain}
      height={SPARK_HEIGHT}
      onRead={onIndex}
      readIndex={index}
      still={still}
      values={values}
    />
  );
  const resultSpark = (values: number[], negative: boolean) =>
    spark(
      values,
      negative ? "var(--destructive)" : "var(--chart-result)",
      values.some((value) => value < 0) ? "range" : "zero"
    );
  return { range, resultSpark, spark };
}
