import { quantityText } from "../lib/count-text";

export interface SaleCount {
  /** Lines of the sale: different products or variants, one per row. */
  lines: number;
  /** Sum of the quantities of those lines. */
  units: number;
}

/** "3 linhas · 8 unidades" ("1 linha · 1 unidade"): the two counts a sale has, never lines alone. */
export function saleCountText({ lines, units }: SaleCount): string {
  return `${quantityText(lines, "linha", "linhas")} · ${quantityText(units, "unidade", "unidades")}`;
}

/** The same counts as a reader says them: a comma, because the middle dot is read as a symbol or skipped. */
export function saleCountSpoken({ lines, units }: SaleCount): string {
  return `${quantityText(lines, "linha", "linhas")}, ${quantityText(units, "unidade", "unidades")}`;
}

/** The sentence said before "Limpar venda" takes the lines out. */
export function clearSaleConsequenceText(count: SaleCount): string {
  return `Isso tira da venda ${quantityText(count.lines, "linha", "linhas")} e ${quantityText(count.units, "unidade", "unidades")}.`;
}
