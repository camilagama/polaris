import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import {
  type StockFieldName,
  stockActionBlock,
  validateStockDraft,
} from "../../inventory/stock-command-model";
import { stockTarget } from "../../inventory/stock-target";
import { decodeSpreadsheet, parseCsv } from "../product-import-csv";
import {
  AMBIGUOUS_VALUE,
  columnOfHeader,
  extraCellsMessage,
  type FileProblem,
  hasExtraCells,
  IMPORT_FILE_PROBLEM_MESSAGES,
  type ImportColumn,
  type ImportFileProblem,
  importNameKey,
  repeatedColumn,
  spreadsheetDecimal,
} from "../product-import-rows";
import { PRODUCT_NAME_REQUIRED } from "../product-opening-model";

// The rows of a spreadsheet that gives stock entry to products the store already has, read and checked in the
// browser before anything is sent. A row is matched to the one variant of the product of that name and then goes
// through the Estoque's own rules for a receipt: `stockActionBlock` (the units on hand have no known cost) and
// `validateStockDraft` (quantity, cost, limit of the balance), with the Estoque's messages. Only what a spreadsheet
// writes and the Estoque's form never sees is read before: "R$" and the dot of the thousands in a cost.

type ReceiptColumn = Extract<ImportColumn, "name" | "quantity" | "unitCost">;

export type ReceiptFileProblem =
  | ImportFileProblem
  | "missing_quantity_column"
  | "missing_unit_cost_column";

export const RECEIPT_FILE_PROBLEM_MESSAGES: Record<
  Exclude<ReceiptFileProblem, "repeated_column">,
  string
> = {
  ...IMPORT_FILE_PROBLEM_MESSAGES,
  missing_quantity_column: 'O arquivo precisa de uma coluna "Quantidade".',
  missing_unit_cost_column:
    'O arquivo precisa de uma coluna "Custo de cada unidade".',
};

// "já com o estoque": a product registered with its stock must not have this row sent again, which would add the
// same units twice.
export const PRODUCT_NOT_FOUND =
  "Produto não encontrado: confira o nome. Se for novo, cadastre em Produtos já com o estoque";
export const PRODUCT_NAME_TWICE =
  "Tem mais de um produto com este nome: dê a entrada pelo Estoque";
export const PRODUCT_HAS_VARIANTS =
  "Este produto tem variantes: dê a entrada pelo Estoque";
export const PRODUCT_ARCHIVED = "Produto arquivado: restaure em Produtos";
export const rowRepeated = (enteringRow: number) =>
  `Linha repetida: o produto é o mesmo da linha ${enteringRow}, e só aquela entra`;

interface ReceiptSourceCells {
  name: string;
  quantity: string;
  unitCost: string;
}

interface ReceiptRowError {
  /** `null` when the error is of the whole row (more cells than the header) or of a field that is not a column. */
  column: ReceiptColumn | null;
  message: string;
}

export interface ReceiptReadyRow {
  /** The balance after the entry, as the preview shows it. */
  balanceAfter: number;
  /** The balance the entry adds to, as the list read it. */
  balanceBefore: number;
  productId: string;
  productName: string;
  quantity: number;
  rowNumber: number;
  source: ReceiptSourceCells;
  /** The cost of each unit as the server takes it: dot as the decimal separator, no thousands. */
  unitCost: string;
  variantId: string;
}

export interface ReceiptRefusedRow {
  /** The line of the same product that enters, whatever this row was refused for. */
  enteringRow?: number;
  errors: ReceiptRowError[];
  /** Refused only for repeating `enteringRow`: the row has no error of its own. */
  onlyRepeated?: boolean;
  rowNumber: number;
  source: ReceiptSourceCells;
}

export type ReceiptPreview =
  | {
      /** Headers of the file that are not columns of the entry: they are left out. */
      ignoredHeaders: string[];
      kind: "ok";
      ready: ReceiptReadyRow[];
      refused: ReceiptRefusedRow[];
    }
  | ({ kind: "problem" } & FileProblem<ReceiptFileProblem>);

type ReceiptBalance = Pick<
  InventoryBalanceEntryReadModel,
  | "isDefaultVariant"
  | "movingAverageCost"
  | "productId"
  | "productName"
  | "productStatus"
  | "quantity"
  | "values"
  | "variantId"
  | "version"
>;

interface Columns {
  ignoredHeaders: string[];
  positions: Record<ReceiptColumn, number>;
}

const RECEIPT_COLUMNS: readonly ReceiptColumn[] = [
  "name",
  "quantity",
  "unitCost",
];

const MISSING_COLUMN_PROBLEM: Record<
  ReceiptColumn,
  Exclude<ReceiptFileProblem, "repeated_column">
> = {
  name: "missing_name_column",
  quantity: "missing_quantity_column",
  unitCost: "missing_unit_cost_column",
};

function isReceiptColumn(
  column: ImportColumn | undefined
): column is ReceiptColumn {
  return column !== undefined && RECEIPT_COLUMNS.some((one) => one === column);
}

function mapHeader(
  header: readonly string[]
): Columns | FileProblem<ReceiptFileProblem> {
  const positions = new Map<ImportColumn, number>();
  const ignoredHeaders: string[] = [];
  for (const [index, text] of header.entries()) {
    const column = columnOfHeader(text);
    const first = column === undefined ? undefined : positions.get(column);
    if (first !== undefined) {
      return repeatedColumn(header[first] ?? "", text);
    }
    if (isReceiptColumn(column)) {
      positions.set(column, index);
    } else if (text.trim() !== "") {
      ignoredHeaders.push(text.trim());
    }
  }
  for (const column of RECEIPT_COLUMNS) {
    if (!positions.has(column)) {
      return { problem: MISSING_COLUMN_PROBLEM[column] };
    }
  }
  return {
    ignoredHeaders,
    positions: {
      name: positions.get("name") ?? 0,
      quantity: positions.get("quantity") ?? 0,
      unitCost: positions.get("unitCost") ?? 0,
    },
  };
}

function sourceOf(
  cells: readonly string[],
  positions: Record<ReceiptColumn, number>
): ReceiptSourceCells {
  return {
    name: cells[positions.name] ?? "",
    quantity: cells[positions.quantity] ?? "",
    unitCost: cells[positions.unitCost] ?? "",
  };
}

type Match =
  | { kind: "variant"; balance: ReceiptBalance }
  | { kind: "refused"; message: string };

function hasVariants(entries: readonly ReceiptBalance[]): boolean {
  const [only] = entries;
  return (
    entries.length > 1 ||
    only === undefined ||
    !only.isDefaultVariant ||
    only.values.length > 0
  );
}

/** The balances of the store grouped by the key of the product's name. */
function balancesByName(
  balances: readonly ReceiptBalance[]
): Map<string, ReceiptBalance[]> {
  const byName = new Map<string, ReceiptBalance[]>();
  for (const balance of balances) {
    const key = importNameKey(balance.productName);
    byName.set(key, [...(byName.get(key) ?? []), balance]);
  }
  return byName;
}

/** A row refused for its own error can come before the row of its product that enters, so this is read at the end. */
function linkToEnteringRows(
  refused: readonly ReceiptRefusedRow[],
  ready: readonly ReceiptReadyRow[]
): ReceiptRefusedRow[] {
  const rowOfName = new Map(
    ready.map((row) => [importNameKey(row.source.name), row.rowNumber])
  );
  return refused.map((row) => {
    const enteringRow = rowOfName.get(importNameKey(row.source.name));
    return enteringRow === undefined ? row : { ...row, enteringRow };
  });
}

function matchProduct(
  name: string,
  byName: ReadonlyMap<string, readonly ReceiptBalance[]>
): Match {
  const entries = byName.get(importNameKey(name));
  const [first] = entries ?? [];
  if (entries === undefined || first === undefined) {
    return { kind: "refused", message: PRODUCT_NOT_FOUND };
  }
  if (entries.some((entry) => entry.productId !== first.productId)) {
    return { kind: "refused", message: PRODUCT_NAME_TWICE };
  }
  if (hasVariants(entries)) {
    return { kind: "refused", message: PRODUCT_HAS_VARIANTS };
  }
  if (first.productStatus === "archived") {
    return { kind: "refused", message: PRODUCT_ARCHIVED };
  }
  return { balance: first, kind: "variant" };
}

const COLUMN_OF_FIELD: Partial<Record<StockFieldName, ReceiptColumn>> = {
  quantity: "quantity",
  unitCost: "unitCost",
};

type RowReading =
  | { kind: "ready"; row: ReceiptReadyRow }
  | { kind: "refused"; errors: ReceiptRowError[] };

function readRow(
  rowNumber: number,
  source: ReceiptSourceCells,
  byName: ReadonlyMap<string, readonly ReceiptBalance[]>,
  today: string
): RowReading {
  if (importNameKey(source.name) === "") {
    return {
      errors: [{ column: "name", message: PRODUCT_NAME_REQUIRED }],
      kind: "refused",
    };
  }
  const match = matchProduct(source.name, byName);
  if (match.kind === "refused") {
    return {
      errors: [{ column: "name", message: match.message }],
      kind: "refused",
    };
  }
  const target = stockTarget({
    ...match.balance,
    listPrice: null,
    sku: null,
    updatedAt: null,
  });
  const blocked = stockActionBlock("receive", target);
  if (blocked !== null) {
    return { errors: [{ column: "name", message: blocked }], kind: "refused" };
  }
  const cost = spreadsheetDecimal(source.unitCost);
  const validation = validateStockDraft(
    {
      action: "receive",
      occurredOn: today,
      quantity: source.quantity,
      unitCost: cost.kind === "ok" ? cost.text : "",
    },
    target,
    today
  );
  const errors: ReceiptRowError[] = validation.issues.map((found) => ({
    column: COLUMN_OF_FIELD[found.field] ?? null,
    message:
      cost.kind === "ambiguous" && found.field === "unitCost"
        ? AMBIGUOUS_VALUE
        : found.message,
  }));
  if (errors.length > 0 || validation.body?.action !== "receive") {
    return { errors, kind: "refused" };
  }
  const { quantity, unitCost } = validation.body;
  return {
    kind: "ready",
    row: {
      balanceAfter: target.quantity + quantity,
      balanceBefore: target.quantity,
      productId: match.balance.productId,
      productName: match.balance.productName,
      quantity,
      rowNumber,
      source,
      unitCost,
      variantId: match.balance.variantId,
    },
  };
}

/**
 * The preview of a file of receipts: the rows that would give entry, with the balance before and after, and the
 * rows refused with the reason of each. A variant gives entry once per file: the second row of it is refused.
 */
export function previewReceipts(
  bytes: Uint8Array,
  balances: readonly ReceiptBalance[],
  today: string
): ReceiptPreview {
  const decoded = decodeSpreadsheet(bytes);
  if (decoded.kind === "too_large") {
    return { kind: "problem", problem: "too_large" };
  }
  const parsed = parseCsv(decoded.text);
  if (parsed.kind !== "ok") {
    const { kind: problem, ...where } = parsed;
    return { kind: "problem", problem, ...where };
  }
  const columns = mapHeader(parsed.header);
  if ("problem" in columns) {
    return { kind: "problem", ...columns };
  }
  const byName = balancesByName(balances);
  const ready: ReceiptReadyRow[] = [];
  const refused: ReceiptRefusedRow[] = [];
  const rowOfVariant = new Map<string, number>();
  for (const { cells, rowNumber } of parsed.records) {
    const source = sourceOf(cells, columns.positions);
    if (hasExtraCells(cells, parsed.header.length)) {
      refused.push({
        errors: [
          { column: null, message: extraCellsMessage(parsed.separator) },
        ],
        rowNumber,
        source,
      });
      continue;
    }
    const reading = readRow(rowNumber, source, byName, today);
    if (reading.kind === "refused") {
      refused.push({ errors: reading.errors, rowNumber, source });
      continue;
    }
    const enteringRow = rowOfVariant.get(reading.row.variantId);
    if (enteringRow !== undefined) {
      refused.push({
        errors: [{ column: "name", message: rowRepeated(enteringRow) }],
        onlyRepeated: true,
        rowNumber,
        source,
      });
      continue;
    }
    rowOfVariant.set(reading.row.variantId, rowNumber);
    ready.push(reading.row);
  }
  return {
    ignoredHeaders: columns.ignoredHeaders,
    kind: "ok",
    ready,
    refused: linkToEnteringRows(refused, ready),
  };
}
