import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import { type FormEvent, useCallback, useState } from "react";
import { focusLater } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import {
  CHANGE_FAULT_UNKNOWN,
  commonFailureMessage,
  rpcErrorCode,
} from "../lib/rpc-error";
import { useHoldSwap } from "../lib/unsent-work";
import { ProductTextField } from "./product-fields";
import {
  changedIds,
  draftText,
  type FieldDrafts,
  saveOneAfterAnother,
  savedSectionText,
  withDraft,
  withoutDraft,
} from "./product-variant-drafts";
import {
  useSaveFocus,
  useSectionReload,
  VariantFieldRow,
  type VariantReread,
  VariantSaveForm,
  VariantSaveNotice,
  type VariantSaveOutcome,
  VariantSection,
} from "./product-variant-parts";
import {
  listPriceFieldText,
  listPriceFromField,
} from "./product-variant-price-model";
import {
  isVariantWriteInDoubt,
  type ProductVariantReadModel,
  VARIANTS_CHANGED_TEXT,
  variantLabel,
} from "./product-variants-model";

const INVALID_PRICE = "Informe um valor em reais, como 59,90.";

export function priceErrorMessage(error: unknown): string {
  const common = commonFailureMessage(error, undefined, { directWrite: true });
  if (common !== undefined) {
    return common;
  }
  const code = rpcErrorCode(error);
  if (code === "SERVICE_UNAVAILABLE" || isVariantWriteInDoubt(error)) {
    return CHANGE_FAULT_UNKNOWN;
  }
  if (code === "CONFLICT") {
    return VARIANTS_CHANGED_TEXT;
  }
  if (code === "BAD_REQUEST") {
    return INVALID_PRICE;
  }
  if (code === "FORBIDDEN") {
    return "Sua conta não tem acesso a esta ação.";
  }
  if (code === "UNAUTHORIZED") {
    return "O preço não foi salvo.";
  }
  return "Não foi possível salvar o preço. Tente novamente.";
}

interface PriceRowProps {
  disabled: boolean;
  invalid: boolean;
  label: string;
  onChange: (variantId: string, saved: string, text: string) => void;
  saved: string;
  text: string;
  variant: ProductVariantReadModel;
}

function PriceRow({
  disabled,
  invalid,
  label,
  onChange,
  saved,
  text,
  variant,
}: PriceRowProps) {
  const id = `product-variant-price-${variant.id}`;
  const handleChange = useCallback(
    (value: string) => onChange(variant.id, saved, value),
    [onChange, saved, variant.id]
  );
  return (
    <VariantFieldRow
      error={invalid ? { id: `${id}-error`, text: INVALID_PRICE } : undefined}
    >
      <ProductTextField
        addon="R$"
        disabled={disabled}
        error={invalid ? INVALID_PRICE : undefined}
        errorOutside
        id={id}
        inputMode="decimal"
        label={`Preço de tabela · ${label}`}
        onChange={handleChange}
        placeholder="Ex.: 49,90"
        value={text}
      />
    </VariantFieldRow>
  );
}

interface PriceSectionProps {
  configuration: ProductVariantConfigurationReadModel;
  onReload: () => Promise<VariantReread>;
  onUpdated: (
    configuration: ProductVariantConfigurationReadModel,
    product: ProductReadModel
  ) => void;
  organizationId: string;
  productId: string;
}

/**
 * The optional list price of each variant. It only pre-fills the listed price
 * of a sale item; the price in the sale command stays the economic fact.
 * One button saves the prices that changed, one after the other: each answer
 * brings the version the next one is sent with.
 */
export function ProductVariantPriceSection({
  configuration,
  onReload,
  onUpdated,
  organizationId,
  productId,
}: PriceSectionProps) {
  const [isPending, setIsPending] = useState(false);
  const [outcome, setOutcome] = useState<VariantSaveOutcome | null>(null);
  const sectionReload = useSectionReload(onReload, outcome, setOutcome);
  const saveFocus = useSaveFocus(isPending, sectionReload.focus.title);
  const [drafts, setDrafts] = useState<FieldDrafts>({});
  const [invalidIds, setInvalidIds] = useState<string[]>([]);
  const rows = configuration.variants.map((variant) => ({
    id: variant.id,
    saved: listPriceFieldText(variant.listPrice),
  }));
  const changed = changedIds(drafts, rows);
  // typed texts that differ from the saved prices are unsent (a save puts the saved text back)
  const saveLabel =
    configuration.variants.length === 1 ? "Salvar preço" : "Salvar preços";
  useHoldSwap(changed.length > 0, saveLabel);

  const handleChange = useCallback(
    (variantId: string, saved: string, text: string) => {
      setDrafts((current) => withDraft(current, variantId, saved, text));
      setInvalidIds((current) => current.filter((id) => id !== variantId));
      setOutcome(null);
    },
    []
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (isPending) {
        return;
      }
      const toSave = configuration.variants.flatMap((variant) => {
        const saved = listPriceFieldText(variant.listPrice);
        const text = draftText(drafts, variant.id, saved);
        return text === saved
          ? []
          : [{ id: variant.id, listPrice: listPriceFromField(text) }];
      });
      const refused = toSave.filter((row) => row.listPrice === undefined);
      if (refused.length > 0) {
        setInvalidIds(refused.map((row) => row.id));
        focusLater(() =>
          document
            .getElementById(`product-variant-price-${refused[0]?.id ?? ""}`)
            ?.focus()
        );
        return;
      }
      setInvalidIds([]);
      setOutcome(null);
      saveFocus.remember();
      setIsPending(true);
      const run = await saveOneAfterAnother(
        toSave,
        configuration.productVersion,
        (row, expectedVersion) =>
          orpcClient.product.setVariantListPrice({
            expectedVersion,
            listPrice: row.listPrice ?? null,
            organizationId,
            productId,
            variantId: row.id,
          }),
        (row, result) => {
          onUpdated(result.configuration, result.product);
          setDrafts((current) => withoutDraft(current, row.id));
        }
      );
      setIsPending(false);
      if (run.failed === null) {
        setOutcome({
          kind: "saved",
          text: savedSectionText(run.changed, "Preço salvo.", "Preços salvos."),
        });
      } else {
        setOutcome({
          kind:
            rpcErrorCode(run.failed.error) === "CONFLICT" ||
            isVariantWriteInDoubt(run.failed.error)
              ? "conflict"
              : "error",
          text: priceErrorMessage(run.failed.error),
        });
      }
    },
    [
      configuration.productVersion,
      configuration.variants,
      drafts,
      isPending,
      onUpdated,
      organizationId,
      productId,
      saveFocus,
    ]
  );

  return (
    <VariantSection
      help="Opcional. Sugere o valor na venda. Deixe vazio para tirar."
      id="product-variant-price"
      title="Preço de tabela das variantes"
      titleRef={sectionReload.focus.title}
    >
      <VariantSaveForm
        buttonLabel={saveLabel}
        disabled={isPending}
        onSubmit={handleSubmit}
      >
        <ul aria-label="Preço de tabela das variantes" className="grid gap-3">
          {configuration.variants.map((variant, index) => {
            const saved = listPriceFieldText(variant.listPrice);
            return (
              <li key={variant.id}>
                <PriceRow
                  disabled={isPending}
                  invalid={invalidIds.includes(variant.id)}
                  label={variantLabel(variant, index)}
                  onChange={handleChange}
                  saved={saved}
                  text={draftText(drafts, variant.id, saved)}
                  variant={variant}
                />
              </li>
            );
          })}
        </ul>
      </VariantSaveForm>
      <VariantSaveNotice
        busy={sectionReload.reloading}
        onBlur={sectionReload.focus.onBlur}
        onFocus={sectionReload.focus.onFocus}
        onReload={sectionReload.reload}
        outcome={outcome}
      />
    </VariantSection>
  );
}
