import type { ProductReadModel } from "@polaris/contracts";
import { formatBrlAmount } from "../lib/format";

/** The text has two decimals always, so the digits alone order it, exactly and at any size. */
const centsOf = (price: string) => BigInt(price.replace(".", ""));

/**
 * The list price of a product in its row: one amount, "menor a maior" between the variants that have a price, or
 * "Sem preço". Null when the variants were not read (an answer or a device copy without them): the row says nothing.
 */
export function listPriceSummary(
  variants: ProductReadModel["variants"]
): string | null {
  if (!variants || variants.length === 0) {
    return null;
  }
  const prices = variants
    .flatMap(({ listPrice }) => (listPrice === null ? [] : [listPrice]))
    .sort((a, b) => Number(centsOf(a) - centsOf(b)));
  const [lowest] = prices;
  const highest = prices.at(-1);
  if (lowest === undefined || highest === undefined) {
    return "Sem preço";
  }
  return centsOf(lowest) === centsOf(highest)
    ? formatBrlAmount(lowest)
    : `${formatBrlAmount(lowest)} a ${formatBrlAmount(highest)}`;
}
