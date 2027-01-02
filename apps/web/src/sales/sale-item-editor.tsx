import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import CircleCheckIcon from "lucide-react/dist/esm/icons/circle-check";
import Trash2Icon from "lucide-react/dist/esm/icons/trash-2";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { type ReactNode, useCallback, useState } from "react";
import { AddRowButton } from "@/lib/add-row-button";
import { cn } from "@/lib/utils";
import { Button, WRAPPING_LINK_CLASS } from "@/ui/button";
import { FieldDescription } from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { InlineConfirm } from "@/ui/inline-confirm";
import { LinkButton } from "@/ui/link-button";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { ProductThumbnail } from "../catalog/product-thumbnail";
import { stockEntryHref } from "../inventory/stock-entry-link";
import { useMediaThumbsEnabled } from "../lib/media-thumbs-flag";
import { focusLater } from "../lib/focus";
import { KEPT_PRICE_NOTICE } from "./last-prices-model";
import { SaleCountLabel } from "./sale-count-label";
import type { SaleCount } from "./sale-count-text";
import { QuantityStepper, TextField } from "./sale-fields";
import {
  belowCostWarning,
  type EvaluationContext,
  type ItemDraft,
  itemFieldKey,
  MAX_SALE_ITEMS,
  MONEY_TEXT_MAX_LENGTH,
  type SaleSummary,
  type StockView,
  stockMissing,
  stepQuantity,
  stockLineText,
  stockView,
} from "./sale-form-model";
import { saleItemPrefix, VariantSearch } from "./sale-variant-picker";

type LocalSearch = (query: string) => Promise<{
  entries: readonly InventoryBalanceEntryReadModel[];
  more: boolean;
}>;

interface ItemEditorProps {
  canAdjustStock: boolean;
  canRemove: boolean;
  /** The capa of the chosen variant's product; absent until a read that carried it, `null` without an image. */
  cover?: string | null | undefined;
  errors: Record<string, string>;
  index: number;
  item: ItemDraft;
  /** Searches this device's collections instead of the server (no connection). */
  localSearch: LocalSearch | undefined;
  onChange: (draftId: string, changes: Partial<ItemDraft>) => void;
  onPick: (draftId: string, entry: InventoryBalanceEntryReadModel) => void;
  onRemove: (draftId: string) => void;
  organizationId: string;
  /** Quantity the other lines of the sale ask for of this same variant; the entry link adds it to this line's. */
  otherLinesQuantity?: number;
  priceHint: string | null;
  stock: EvaluationContext["stock"];
  stockWarning: string | undefined;
  /** This line in the summary, once the whole sale adds up. */
  summaryLine: SaleSummary["lines"][number] | undefined;
}

/**
 * One line of the sale. Before a variant is chosen it is only the search; once chosen, the variant is one line with a
 * check, its balance and "Trocar", and the quantity and prices appear under it. "Trocar" opens the search again with
 * the current variant marked among the suggestions, and leaving it without a choice keeps the line as it was.
 */
export function ItemEditor({
  canAdjustStock,
  canRemove,
  cover,
  errors,
  index,
  item,
  localSearch,
  onChange,
  onPick,
  onRemove,
  organizationId,
  otherLinesQuantity = 0,
  priceHint,
  stock,
  stockWarning,
  summaryLine,
}: ItemEditorProps) {
  const prefix = saleItemPrefix(item.draftId);
  const changeId = `${prefix}-change`;
  const [changing, setChanging] = useState(false);
  const [removing, setRemoving] = useState(false);
  if (removing && !canRemove) {
    setRemoving(false);
  }
  const removeId = `${prefix}-remove`;
  const chosen = item.variantId !== "";
  const searching = !chosen || changing;
  const name = chosen ? item.label : `item ${index + 1}`;
  const stockState = chosen
    ? stockView(stock[item.variantId], canAdjustStock)
    : null;
  const missing = stockMissing(item.quantity, stockState, otherLinesQuantity);
  // without a connection the cost of this device is not shown, so nothing is compared with it
  const costWarning =
    localSearch === undefined
      ? belowCostWarning(item.chargedUnitPrice, stock[item.variantId])
      : undefined;
  const pickError =
    errors[itemFieldKey(item.draftId, "product")] ??
    errors[itemFieldKey(item.draftId, "variant")];
  const handlePick = useCallback(
    (entry: InventoryBalanceEntryReadModel) => {
      setChanging(false);
      setRemoving(false);
      onPick(item.draftId, entry);
    },
    [item.draftId, onPick]
  );
  const handleChange = useCallback(() => {
    setRemoving(false);
    setChanging(true);
  }, []);
  const handleCancel = useCallback(() => {
    setChanging(false);
    focusLater(() => document.getElementById(changeId)?.focus());
  }, [changeId]);
  const handleQuantity = useCallback(
    (value: string) => onChange(item.draftId, { quantity: value }),
    [item.draftId, onChange]
  );
  const handleListed = useCallback(
    (value: string) => onChange(item.draftId, { listedUnitPrice: value }),
    [item.draftId, onChange]
  );
  const handleCharged = useCallback(
    (value: string) => onChange(item.draftId, { chargedUnitPrice: value }),
    [item.draftId, onChange]
  );
  const handleRemove = useCallback(() => {
    if (chosen) {
      setRemoving(true);
      return;
    }
    onRemove(item.draftId);
  }, [chosen, item.draftId, onRemove]);
  const handleRemoveConfirm = useCallback(
    () => onRemove(item.draftId),
    [item.draftId, onRemove]
  );
  const handleRemoveKeep = useCallback(() => setRemoving(false), []);
  const removeOpener = useCallback(
    () => document.getElementById(removeId),
    [removeId]
  );
  return (
    <fieldset className="grid min-w-0 gap-3 border-border border-t pt-4 first-of-type:border-t-0 first-of-type:pt-0">
      <legend className="sr-only">Item {index + 1}</legend>
      <div
        className={cn(
          "flex items-start gap-3",
          !searching && "max-[17.5rem]:gap-0"
        )}
      >
        <div className="grid min-w-0 flex-1 gap-1">
          {searching ? (
            <VariantSearch
              autoFocus={changing}
              error={pickError}
              id={prefix}
              localSearch={localSearch}
              onCancel={changing ? handleCancel : undefined}
              onPick={handlePick}
              organizationId={organizationId}
              selectedVariantId={changing ? item.variantId : undefined}
            />
          ) : (
            <ChosenVariant
              changeId={changeId}
              cover={cover}
              entryHref={shortStockEntryHref({
                canAdjustStock,
                missing,
                stockState,
                stockWarning,
                variantId: item.variantId,
              })}
              item={item}
              offline={localSearch !== undefined}
              onChange={handleChange}
              stockState={stockState}
            />
          )}
        </div>
        {canRemove ? (
          <Button
            aria-label={`Remover ${name}`}
            className="text-muted-foreground hover:text-destructive"
            id={removeId}
            onClick={handleRemove}
            size="icon"
            type="button"
            variant="ghost"
          >
            <Trash2Icon aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {removing && chosen ? (
        <InlineConfirm
          action="remoção"
          confirmLabel="Remover item"
          keepLabel="Manter item"
          object={name}
          onConfirm={handleRemoveConfirm}
          onKeep={handleRemoveKeep}
          opener={removeOpener}
        >
          Remover este item tira a quantidade e os preços digitados da venda.
        </InlineConfirm>
      ) : null}
      {chosen ? (
        <ChosenItemFields
          costWarning={costWarning}
          errors={errors}
          item={item}
          onCharged={handleCharged}
          onListed={handleListed}
          onQuantity={handleQuantity}
          prefix={prefix}
          priceHint={priceHint}
          stockWarning={stockWarning}
          summaryLine={summaryLine}
        />
      ) : null}
    </fieldset>
  );
}

function shortStockEntryHref({
  canAdjustStock,
  missing,
  stockState,
  stockWarning,
  variantId,
}: {
  canAdjustStock: boolean;
  missing: ReturnType<typeof stockMissing>;
  stockState: StockView | null;
  stockWarning: string | undefined;
  variantId: string;
}): string | null {
  const short = stockState?.needsEntry || stockWarning !== undefined;
  return canAdjustStock && short ? stockEntryHref(variantId, missing) : null;
}

interface ChosenVariantProps {
  changeId: string;
  cover?: string | null | undefined;
  entryHref: string | null;
  item: ItemDraft;
  /** Without a connection the cost on this device is not shown. */
  offline: boolean;
  onChange: () => void;
  stockState: StockView | null;
}

/**
 * "✓ Camiseta · Preta   Trocar": the chosen variant in one line; under it, the stock and the cost on one line of support,
 * never the stock beside the name, where its dot could start the wrapped line. The block is one grid at every width, so
 * the support line and the entry link start in the column of the name whatever the thumbnail measures. Below 17.5 rem of
 * window "Trocar" goes under the name too, so no word of the name breaks: the button gives up its border and pulls back
 * its side padding, so its text starts where the name starts, and the name takes the gap before the trash, whose button
 * has its own room around the icon. The entry link does the same at every width with a padding that stands for the border,
 * which keeps its size; it has no limit of width but the column and that margin, and its label wraps beyond them.
 */
function ChosenVariant({
  changeId,
  cover,
  entryHref,
  item,
  offline,
  onChange,
  stockState,
}: ChosenVariantProps) {
  const costText = offline ? null : stockState?.costText;
  const thumbs = useMediaThumbsEnabled();
  const nameColumn = thumbs ? "col-start-3" : "col-start-2";
  const narrowColumn = thumbs
    ? "max-[17.5rem]:col-start-3"
    : "max-[17.5rem]:col-start-2";
  return (
    <div
      className={cn(
        "grid gap-x-2 gap-y-0.5",
        thumbs
          ? "grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center max-[17.5rem]:grid-cols-[auto_auto_minmax(0,1fr)]"
          : "grid-cols-[auto_minmax(0,1fr)_auto] items-start max-[17.5rem]:grid-cols-[auto_minmax(0,1fr)]"
      )}
    >
      {thumbs ? (
        <ProductThumbnail assetId={cover} name={item.label} size={32} />
      ) : null}
      <CircleCheckIcon
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0 text-foreground",
          thumbs ? "" : "mt-0.5"
        )}
      />
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="font-medium">{item.label}</span>
      </p>
      <Button
        className={cn(
          "shrink-0 text-support max-[17.5rem]:-ms-2.5 max-[17.5rem]:justify-self-start max-[17.5rem]:border-0",
          narrowColumn
        )}
        id={changeId}
        onClick={onChange}
        size="sm"
        type="button"
        variant="ghost"
      >
        Trocar<span className="sr-only"> variante de {item.label}</span>
      </Button>
      {stockState || costText ? (
        <p
          className={cn(
            SUPPORT_CLASS,
            "col-end-[-1] [overflow-wrap:anywhere]",
            nameColumn
          )}
        >
          {stockState ? (
            <span
              className={cn(stockState.tone === "warning" && "text-warning")}
              id={`${saleItemPrefix(item.draftId)}-stock`}
              role="status"
            >
              {stockLineText(stockState)}
            </span>
          ) : null}
          {stockState && costText ? (
            <>
              {" "}
              <span aria-hidden="true">{"·\u00A0"}</span>
            </>
          ) : null}
          {costText ? <MoneyText inline text={costText} /> : null}
        </p>
      ) : null}
      {entryHref ? (
        <LinkButton
          className={cn(
            WRAPPING_LINK_CLASS,
            "col-end-[-1] -ms-2.75 mt-0.5 max-w-none justify-self-start border-0 px-2.75 py-0.5 text-support!",
            nameColumn
          )}
          href={entryHref}
          size="sm"
          variant="ghost"
        >
          Dar entrada no estoque
          <span className="sr-only"> de {item.label}</span>
        </LinkButton>
      ) : null}
    </div>
  );
}

function WarningLine({ children }: { children: ReactNode }) {
  return (
    <p
      className="flex items-start gap-1.5 text-support text-warning"
      role="status"
    >
      <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0" />
      {children}
    </p>
  );
}

interface ChosenItemFieldsProps {
  costWarning: string | undefined;
  errors: Record<string, string>;
  item: ItemDraft;
  onCharged: (value: string) => void;
  onListed: (value: string) => void;
  onQuantity: (value: string) => void;
  prefix: string;
  priceHint: string | null;
  stockWarning: string | undefined;
  summaryLine: SaleSummary["lines"][number] | undefined;
}

/** Quantity and prices: only once the variant is chosen. */
function ChosenItemFields({
  costWarning,
  errors,
  item,
  onCharged,
  onListed,
  onQuantity,
  prefix,
  priceHint,
  stockWarning,
  summaryLine,
}: ChosenItemFieldsProps) {
  const keptNoteId =
    priceHint === KEPT_PRICE_NOTICE ? `${prefix}-price-note` : undefined;
  return (
    <>
      {stockWarning ? <WarningLine>{stockWarning}</WarningLine> : null}
      {/* the two prices share a row from 18.15 rem of item (2 × 8.7 rem + the gap): 8.7 rem is what a price of five digits with cents (99999,99) needs, and the row stops growing at 20.75 rem (10 rem each); below it they stack. No container query: the fields reflow by their own width */}
      <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
        <QuantityStepper
          error={errors[itemFieldKey(item.draftId, "quantity")]}
          id={`${prefix}-quantity`}
          label="Quantidade"
          less={stepQuantity(item.quantity, -1)}
          more={stepQuantity(item.quantity, 1)}
          onChange={onQuantity}
          subject={item.label}
          value={item.quantity}
        />
        {summaryLine ? (
          <span className="ml-auto flex min-h-ctl-md items-center font-semibold">
            <MoneyText text={summaryLine.lineTotalText} />
          </span>
        ) : null}
      </div>
      <div className="grid max-w-[20.75rem] grid-cols-[repeat(auto-fit,minmax(min(100%,8.7rem),1fr))] items-start gap-3">
        <TextField
          addon="R$"
          describedById={keptNoteId}
          error={errors[itemFieldKey(item.draftId, "chargedUnitPrice")]}
          id={`${prefix}-charged`}
          inputMode="decimal"
          label="Preço cobrado (un.)"
          maxLength={MONEY_TEXT_MAX_LENGTH}
          onChange={onCharged}
          placeholder="Ex.: 49,90"
          value={item.chargedUnitPrice}
        />
        <TextField
          addon="R$"
          error={errors[itemFieldKey(item.draftId, "listedUnitPrice")]}
          id={`${prefix}-listed`}
          inputMode="decimal"
          label="Preço de tabela (un.)"
          maxLength={MONEY_TEXT_MAX_LENGTH}
          onChange={onListed}
          placeholder="Ex.: 59,90"
          value={item.listedUnitPrice}
        />
      </div>
      {costWarning ? (
        <WarningLine>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <MoneyText inline text={costWarning} />
          </span>
        </WarningLine>
      ) : null}
      {priceHint || summaryLine?.negotiationText ? (
        <FieldDescription
          className="min-w-0"
          id={keptNoteId}
          role={priceHint ? "note" : undefined}
        >
          {priceHint}
          {summaryLine?.negotiationText ? (
            <span className={cn("block", SUPPORT_CLASS, priceHint && "mt-0.5")}>
              <MoneyText inline text={summaryLine.negotiationText} />
            </span>
          ) : null}
        </FieldDescription>
      ) : null}
    </>
  );
}

/**
 * "N linhas · M unidades" beside "Itens": the counts cover only the lines with a variant chosen, never the empty line
 * "Adicionar item" opens. Nothing is drawn while no variant is chosen, so the panel starts at its first field.
 */
export function ItemsCount({ count }: { count: SaleCount }) {
  if (count.lines === 0) {
    return null;
  }
  return (
    <div
      className={cn(SUPPORT_CLASS, "max-md:mr-auto")}
      data-slot="items-count"
    >
      <SaleCountLabel count={count} />
    </div>
  );
}

export const ADD_ITEM_BUTTON_ID = "sale-add-item";

/** "Adicionar item" only after the first variant is chosen: before it, the search of the first line is the way in. */
export function AddItemButton({
  chosen,
  onAdd,
  total,
}: {
  chosen: number;
  onAdd: () => void;
  total: number;
}) {
  if (chosen === 0) {
    return null;
  }
  return (
    <AddRowButton
      disabled={total >= MAX_SALE_ITEMS}
      id={ADD_ITEM_BUTTON_ID}
      onClick={onAdd}
    >
      Adicionar item
    </AddRowButton>
  );
}
