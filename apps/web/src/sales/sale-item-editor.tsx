import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import CircleCheckIcon from "lucide-react/dist/esm/icons/circle-check";
import Trash2Icon from "lucide-react/dist/esm/icons/trash-2";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { useCallback, useState } from "react";
import { AddRowButton } from "@/lib/add-row-button";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/ui/button";
import { FieldDescription } from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { InlineConfirm } from "@/ui/inline-confirm";
import { ProductThumbnail } from "../catalog/product-thumbnail";
import { stockEntryHref } from "../inventory/stock-entry-link";
import { useMediaThumbsEnabled } from "../lib/media-thumbs-flag";
import { focusLater } from "../lib/focus";
import { KEPT_PRICE_NOTICE } from "./last-prices-model";
import { SaleCountLabel } from "./sale-count-label";
import type { SaleCount } from "./sale-count-text";
import { QuantityStepper, TextField } from "./sale-fields";
import {
  type EvaluationContext,
  type ItemDraft,
  itemFieldKey,
  MAX_SALE_ITEMS,
  type SaleSummary,
  type StockView,
  stockMissing,
  stepQuantity,
  stockLineText,
  stockView,
} from "./sale-form-model";
import { VariantSearch } from "./sale-variant-picker";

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
  const prefix = `sale-item-${item.draftId}`;
  const changeId = `${prefix}-change`;
  const [changing, setChanging] = useState(false);
  const [removing, setRemoving] = useState(false);
  const removeId = `${prefix}-remove`;
  const chosen = item.variantId !== "";
  const searching = !chosen || changing;
  const name = chosen ? item.label : `item ${index + 1}`;
  const stockState = chosen
    ? stockView(stock[item.variantId], canAdjustStock)
    : null;
  const missing = stockMissing(item.quantity, stockState, otherLinesQuantity);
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
      <div className="flex items-start gap-3">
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
              item={item}
              offline={localSearch !== undefined}
              onChange={handleChange}
              stockState={stockState}
            />
          )}
          {!searching &&
          canAdjustStock &&
          (stockState?.needsEntry || stockWarning !== undefined) ? (
            <a
              className={cn(
                buttonVariants({ size: "sm", variant: "ghost" }),
                "justify-self-start text-support"
              )}
              href={stockEntryHref(item.variantId, missing)}
            >
              Dar entrada no estoque
              <span className="sr-only"> de {item.label}</span>
            </a>
          ) : null}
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
      {removing && chosen && canRemove ? (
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

interface ChosenVariantProps {
  changeId: string;
  cover?: string | null | undefined;
  item: ItemDraft;
  /** Without a connection the cost on this device is not shown. */
  offline: boolean;
  onChange: () => void;
  stockState: StockView | null;
}

/** "✓ Camiseta · Preta · Saldo 6   Trocar": the chosen variant in one line, the cost under it. */
function ChosenVariant({
  changeId,
  cover,
  item,
  offline,
  onChange,
  stockState,
}: ChosenVariantProps) {
  const costText = offline ? null : stockState?.costText;
  const thumbs = useMediaThumbsEnabled();
  return (
    <div className="grid gap-0.5">
      <div
        className={cn("flex gap-2", thumbs ? "items-center" : "items-start")}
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
          {stockState ? (
            <>
              {" "}
              <span aria-hidden="true" className="text-muted-foreground">
                {"·\u00A0"}
              </span>
              <span
                className={cn(
                  "text-support",
                  stockState.tone === "warning"
                    ? "text-warning"
                    : "text-muted-foreground"
                )}
                id={`sale-item-${item.draftId}-stock`}
                role="status"
              >
                {stockLineText(stockState)}
              </span>
            </>
          ) : null}
        </p>
        <Button
          className="shrink-0 text-support"
          id={changeId}
          onClick={onChange}
          size="sm"
          type="button"
          variant="ghost"
        >
          Trocar<span className="sr-only"> variante de {item.label}</span>
        </Button>
      </div>
      {costText ? (
        <p
          className={cn(
            "text-muted-foreground text-support",
            thumbs ? "pl-16" : "pl-6"
          )}
        >
          <MoneyText inline text={costText} />
        </p>
      ) : null}
    </div>
  );
}

interface ChosenItemFieldsProps {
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
      {stockWarning ? (
        <p
          className="flex items-start gap-1.5 text-support text-warning"
          role="status"
        >
          <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0" />
          {stockWarning}
        </p>
      ) : null}
      {/* 18.25 rem: a price of five digits with cents (99999,99) fits in half of the item from 17.94 rem; below that the fields stack. From 27 rem the three fields share one row and the total goes under them, to the right; from 34 rem the total fits beside them and the price fields stop growing at 10 rem */}
      <div className="@container">
        <div className="flex @[18.25rem]:grid @[18.25rem]:grid-cols-[minmax(min-content,1fr)_minmax(0,1fr)] @[27rem]:grid-cols-[min-content_minmax(0,1fr)_minmax(0,1fr)] @[34rem]:grid-cols-[min-content_minmax(0,10rem)_minmax(0,10rem)_auto] flex-col @[18.25rem]:items-start gap-x-3 gap-y-3 @max-[18.25rem]:[&>:first-child]:self-start">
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
          <TextField
            addon="R$"
            className="@[27rem]:col-start-2 @[18.25rem]:row-start-2 @[27rem]:row-start-1"
            describedById={keptNoteId}
            error={errors[itemFieldKey(item.draftId, "chargedUnitPrice")]}
            id={`${prefix}-charged`}
            inputMode="decimal"
            label="Preço cobrado (un.)"
            maxLength={22}
            onChange={onCharged}
            placeholder="Ex.: 49,90"
            value={item.chargedUnitPrice}
          />
          <TextField
            addon="R$"
            className="@[27rem]:col-start-3 @[18.25rem]:row-start-2 @[27rem]:row-start-1"
            error={errors[itemFieldKey(item.draftId, "listedUnitPrice")]}
            id={`${prefix}-listed`}
            inputMode="decimal"
            label="Preço de tabela (un.)"
            maxLength={22}
            onChange={onListed}
            placeholder="Ex.: 59,90"
            value={item.listedUnitPrice}
          />
          {summaryLine ? (
            <span className="@[27rem]:col-span-2 @[34rem]:col-span-1 @[18.25rem]:col-start-2 @[27rem]:col-start-2 @[34rem]:col-start-4 @[18.25rem]:row-start-1 @[27rem]:row-start-2 @[34rem]:row-start-1 flex min-h-ctl-md items-center self-end justify-self-end font-semibold">
              <MoneyText text={summaryLine.lineTotalText} />
            </span>
          ) : null}
        </div>
      </div>
      {priceHint || summaryLine?.negotiationText ? (
        <FieldDescription
          className="min-w-0"
          id={keptNoteId}
          role={priceHint ? "note" : undefined}
        >
          {priceHint}
          {summaryLine?.negotiationText ? (
            <span className={cn("block text-warning", priceHint && "mt-0.5")}>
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
      className="text-muted-foreground text-support max-md:mr-auto"
      data-slot="items-count"
    >
      <SaleCountLabel count={count} />
    </div>
  );
}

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
    <AddRowButton disabled={total >= MAX_SALE_ITEMS} onClick={onAdd}>
      Adicionar item
    </AddRowButton>
  );
}
