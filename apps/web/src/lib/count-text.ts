import { formatQuantity } from "./format";

export function countText(count: number, one: string, many: string): string {
  return `${formatQuantity(count)} ${pluralWord(count, one, many)}`;
}

export function pluralWord(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

export function quantityText(count: number, one: string, many: string): string {
  return countText(count, one, many);
}
