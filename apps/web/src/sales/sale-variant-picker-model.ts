import type {
  InventoryBalanceEntryReadModel,
  InventoryBalanceReadModel,
  PolarisRpcClient,
} from "@polaris/contracts";
import { STOCK_QUERY_MAX } from "../catalog/products-link-model";
import { variantFullLabel } from "../inventory/stock-target";
import { countText } from "../lib/count-text";
import { formatBrlAmount, formatQuantity } from "../lib/format";
import { readErrorMessage } from "../lib/rpc-error";
import {
  type ItemDraft,
  type Loadable,
  NEW_PRODUCT_HREF,
  NO_PRODUCT_MESSAGE,
} from "./sale-form-model";

/** How many matches the picker shows; typing narrows them down. */
export const PICKER_RESULT_LIMIT = 20;

type ListBalancesInput = Parameters<
  PolarisRpcClient["inventory"]["listBalances"]
>[0];

/** The search text both the server read and this device's search use: trimmed, at most what the server accepts. */
export function variantSearchText(query: string): string {
  return query.trim().slice(0, STOCK_QUERY_MAX);
}

/** One read of sellable variants (active products only), searched by text. */
export function variantSearchRequest(
  organizationId: string,
  query: string,
  withCover = false
): ListBalancesInput {
  const text = variantSearchText(query);
  return {
    limit: PICKER_RESULT_LIMIT,
    organizationId,
    productStatus: "active",
    stock: "all",
    ...(text === "" ? {} : { query: text }),
    ...(withCover ? { withCover: true } : {}),
  };
}

/** Re-reads the balances of the variants already on the sale, one call. */
export function lineBalancesRequest(
  organizationId: string,
  variantIds: readonly string[],
  withCover = false
): ListBalancesInput {
  return {
    limit: 100,
    organizationId,
    productStatus: "all",
    stock: "all",
    variantIds: [...variantIds],
    ...(withCover ? { withCover: true } : {}),
  };
}

/**
 * The lines that must be read again for their cover: the flag that asks for it changed since the last time it was
 * seen (`seen` is null before the first one), so the balances already loaded were read without, or with, a cover the
 * screen now treats differently. An unchanged flag is no reason for a read.
 */
export function linesToReadForCover(
  seen: boolean | null,
  withCover: boolean,
  variantIds: readonly string[]
): readonly string[] {
  return seen === null || seen === withCover ? [] : variantIds;
}

/**
 * What the sale does when the cover flag may have changed: reads the open lines again if it did, once, and only
 * against the server (a local workspace already carries the cover of the device's copy). Returns the flag to keep as
 * the last one seen.
 */
export function rereadLinesForCover(args: {
  local: boolean;
  openVariantIds: readonly string[];
  read: (variantIds: readonly string[]) => Promise<unknown>;
  seen: boolean | null;
  withCover: boolean;
}): boolean {
  const ids = linesToReadForCover(
    args.seen,
    args.withCover,
    args.openVariantIds
  );
  if (ids.length > 0 && !args.local) {
    args.read(ids).catch(() => undefined);
  }
  return args.withCover;
}

export interface PickerOption {
  detail: string;
  entry: InventoryBalanceEntryReadModel;
  id: string;
  label: string;
  tone: "ok" | "warning";
}

function stockText(entry: InventoryBalanceEntryReadModel): string {
  return entry.quantity === 0
    ? "Sem saldo"
    : `Saldo ${formatQuantity(entry.quantity)}`;
}

/** The list faces the customer at the counter: it says the list price, never the average cost. */
function detailText(entry: InventoryBalanceEntryReadModel): string {
  const parts = [stockText(entry)];
  if (entry.listPrice !== null) {
    // the no-break space keeps the label with its amount when the line wraps
    parts.push(`Tabela\u00a0${formatBrlAmount(entry.listPrice)}`);
  }
  if (entry.sku) {
    parts.push(`SKU ${entry.sku}`);
  }
  return parts.join(" · ");
}

export function pickerOptions(
  entries: readonly InventoryBalanceEntryReadModel[]
): PickerOption[] {
  return entries.map((entry) => ({
    detail: detailText(entry),
    entry,
    id: entry.variantId,
    label: variantFullLabel(entry),
    tone: entry.quantity === 0 ? "warning" : "ok",
  }));
}

export type PickerView =
  | { kind: "loading"; message: string }
  | { kind: "error"; message: string }
  | { href: string; kind: "empty"; message: string }
  | { href: string; kind: "no-match"; message: string }
  | {
      kind: "ready";
      /** The options answer what is in the field now; false while they are the previous search's. */
      current: boolean;
      hint: string | null;
      options: PickerOption[];
      status: string;
    };

/** What a search read brings, and the text (normalized) it answered. */
export interface PickerRead {
  /** Absent only for a caller that has no search in flight: the result is then the field's. */
  answeredFor?: string;
  entries: readonly InventoryBalanceEntryReadModel[];
  more: boolean;
}

/**
 * The list follows the text the server (or the device) answered, never the field alone: until the answer for the
 * field's text arrives, an empty previous answer reads as "searching" and one with options keeps them, marked as not
 * current so that Enter does not choose from them.
 */
export function pickerView(
  load: Loadable<PickerRead>,
  query: string
): PickerView {
  if (load.status === "loading") {
    return { kind: "loading", message: "Buscando variantes…" };
  }
  if (load.status === "error") {
    return { kind: "error", message: load.message };
  }
  const answered = load.value.answeredFor;
  const current =
    answered === undefined || answered === variantSearchText(query);
  const text = answered ?? query.trim();
  if (load.value.entries.length === 0) {
    if (!current) {
      return { kind: "loading", message: "Buscando variantes…" };
    }
    // the address is fixed: what was typed never goes in it
    return text === ""
      ? { href: NEW_PRODUCT_HREF, kind: "empty", message: NO_PRODUCT_MESSAGE }
      : {
          href: NEW_PRODUCT_HREF,
          kind: "no-match",
          message: `Nenhuma variante com “${text}”. Confira o nome, a variante ou o SKU.`,
        };
  }
  const options = pickerOptions(load.value.entries);
  return {
    current,
    hint: load.value.more
      ? `Mostrando as primeiras ${PICKER_RESULT_LIMIT} variantes. Digite para refinar a busca.`
      : null,
    kind: "ready",
    options,
    status: current
      ? `${countText(options.length, "variante encontrada", "variantes encontradas")}.`
      : "",
  };
}

/**
 * A store with nothing to sell says so under the field, without waiting for a touch: it is the state of the store,
 * not a suggestion. A search with no match is said inside the suggestions.
 */
export function storeHasNothingToSell(
  view: PickerView
): view is Extract<PickerView, { kind: "empty" }> {
  return view.kind === "empty";
}

export function pickerErrorMessage(error: unknown): string {
  return readErrorMessage(error, "as variantes");
}

/** What choosing a variant sets on the line; prices and quantity stay as typed. */
export function itemChangesForEntry(
  entry: InventoryBalanceEntryReadModel
): Pick<ItemDraft, "label" | "productId" | "variantId"> {
  return {
    label: variantFullLabel(entry),
    productId: entry.productId,
    variantId: entry.variantId,
  };
}

/**
 * A variant's balance as the sale keeps it in memory, with the cover of its product when the read carried it. The
 * cover is for drawing only: the sale draft, the queue and the snapshot never hold it.
 */
export type SaleBalance = InventoryBalanceReadModel & {
  coverAssetId?: string | null;
};

/** The line's balance, from the same read that listed the variant. */
export function balanceOfEntry(
  entry: InventoryBalanceEntryReadModel
): SaleBalance {
  return {
    ...(entry.coverAssetId === undefined
      ? {}
      : { coverAssetId: entry.coverAssetId }),
    movingAverageCost: entry.movingAverageCost,
    quantity: entry.quantity,
    variantId: entry.variantId,
    version: entry.version,
  };
}

const GONE_MESSAGE =
  "Esta variante não aparece mais entre os produtos ativos. Troque a variante ou remova o item.";

/**
 * Applies a re-read of the lines' balances: every requested variant gets its
 * new balance, and one the server no longer lists gets a warning instead.
 */
export function stockAfterRefresh(
  previous: Readonly<Record<string, Loadable<SaleBalance>>>,
  requestedIds: readonly string[],
  entries: readonly InventoryBalanceEntryReadModel[]
): Record<string, Loadable<SaleBalance>> {
  const next = { ...previous };
  const found = new Map(entries.map((entry) => [entry.variantId, entry]));
  for (const variantId of requestedIds) {
    const entry = found.get(variantId);
    next[variantId] = entry
      ? { status: "ready", value: balanceOfEntry(entry) }
      : { message: GONE_MESSAGE, status: "error" };
  }
  return next;
}

/** Splits ids into reads of at most `size`, the server's limit per call. */
export function chunkIds(ids: readonly string[], size = 100): string[][] {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }
  return chunks;
}

export function coversOfStock(
  stock: Readonly<Record<string, Loadable<SaleBalance>>>
): Record<string, string | null> {
  const covers: Record<string, string | null> = {};
  for (const [variantId, balance] of Object.entries(stock)) {
    if (
      balance.status === "ready" &&
      balance.value.coverAssetId !== undefined
    ) {
      covers[variantId] = balance.value.coverAssetId;
    }
  }
  return covers;
}
