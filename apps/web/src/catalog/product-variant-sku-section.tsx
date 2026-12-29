import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useConnectionOnline } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import { rpcErrorCode } from "../lib/rpc-error";
import { useHoldSwap } from "../lib/unsent-work";
import { useKeptFieldDrafts } from "./kept-variant-fields";
import { useSendOwnWrite } from "./product-edit-version";
import { ProductTextField } from "./product-fields";
import {
  changedIds,
  draftText,
  saveOneAfterAnother,
  savedSectionText,
  withDraft,
  withoutDraft,
} from "./product-variant-drafts";
import {
  useNoteSend,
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
  duplicateSkuMessage,
  isDuplicateSkuError,
  isVariantWriteInDoubt,
  type ProductVariantReadModel,
  skuLengthError,
  variantLabel,
  variantSkuErrorMessage,
} from "./product-variants-model";

/** The SKU another variant already has, said at the field of the variant that was typed (U-14). */
interface SkuFieldError {
  text: string;
  variantId: string;
}

const SKU_SECTION_TITLE = "SKU das variantes";

const skuFieldId = (variantId: string) => `product-variant-sku-${variantId}`;

interface SkuRowProps {
  disabled: boolean;
  /** Set when this row is the one whose SKU was refused as a duplicate. */
  error: string | undefined;
  label: string;
  onChange: (variantId: string, saved: string, text: string) => void;
  saved: string;
  text: string;
  variant: ProductVariantReadModel;
}

function SkuRow({
  disabled,
  error,
  label,
  onChange,
  saved,
  text,
  variant,
}: SkuRowProps) {
  const id = skuFieldId(variant.id);
  // no native maxLength: it would cut a pasted code in silence; the whole text stays and the field says the count
  const lengthError = skuLengthError(text);
  const shownError = error ?? lengthError ?? undefined;
  const handleChange = useCallback(
    (value: string) => onChange(variant.id, saved, value),
    [onChange, saved, variant.id]
  );
  return (
    <VariantFieldRow
      error={
        shownError
          ? {
              id: `${id}-error`,
              live: error ? "assertive" : "polite",
              text: shownError,
            }
          : undefined
      }
    >
      <ProductTextField
        disabled={disabled}
        error={shownError}
        errorOutside
        id={id}
        label={`SKU · ${label}`}
        onChange={handleChange}
        value={text}
      />
    </VariantFieldRow>
  );
}

interface SkuSectionProps {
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
 * The SKU of each variant. One button saves the codes that changed, one after the other: each answer brings the
 * version the next one is sent with. A SKU another variant already has stops the run at that field.
 */
export function ProductVariantSkuSection({
  configuration,
  onReload,
  onUpdated,
  organizationId,
  productId,
}: SkuSectionProps) {
  const sendOwnWrite = useSendOwnWrite();
  const noteSend = useNoteSend();
  const online = useConnectionOnline();
  const [isPending, setIsPending] = useState(false);
  const [outcome, setOutcome] = useState<VariantSaveOutcome | null>(null);
  const sectionReload = useSectionReload(onReload, outcome, setOutcome);
  const saveFocus = useSaveFocus(isPending, sectionReload.focus.title);
  const [fieldError, setFieldError] = useState<SkuFieldError | null>(null);
  const rows = configuration.variants.map((variant) => ({
    id: variant.id,
    saved: variant.sku ?? "",
  }));
  const [drafts, setDrafts, forgetKept] = useKeptFieldDrafts(
    productId,
    "sku",
    rows
  );
  // a SKU saved from elsewhere (the warning's clear button of the default variant) shows in the field: a draft that
  // started from another saved text is stale, so the field shows what is saved
  const texts = rows.map((row) => draftText(drafts, row.id, row.saved));
  const saveLabel =
    configuration.variants.length === 1 ? "Salvar SKU" : "Salvar SKUs";
  useHoldSwap(changedIds(drafts, rows).length > 0, saveLabel);
  const tooLongRow = rows.find((_, index) =>
    skuLengthError(texts[index] ?? "")
  );

  // the refused SKU is said at its field, and the focus goes to it (the rows are disabled while the save is in flight)
  useEffect(() => {
    if (fieldError) {
      const { variantId } = fieldError;
      focusLater(() => document.getElementById(skuFieldId(variantId))?.focus());
    }
  }, [fieldError]);

  const handleChange = useCallback(
    (variantId: string, saved: string, text: string) => {
      setDrafts((current) => withDraft(current, variantId, saved, text));
      setOutcome(null);
      setFieldError(null);
    },
    []
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (isPending) {
        return;
      }
      if (tooLongRow !== undefined) {
        // the count is said at the field, which can be above the part of the list in view
        focusLater(() =>
          document.getElementById(skuFieldId(tooLongRow.id))?.focus()
        );
        return;
      }
      const toSave = configuration.variants.flatMap((variant) => {
        const saved = variant.sku ?? "";
        const text = draftText(drafts, variant.id, saved);
        return text === saved ? [] : [{ id: variant.id, text }];
      });
      setOutcome(null);
      setFieldError(null);
      saveFocus.remember();
      setIsPending(true);
      const run = await saveOneAfterAnother(
        toSave,
        configuration.productVersion,
        (row, expectedVersion) =>
          sendOwnWrite(productId, expectedVersion, () =>
            orpcClient.product.setVariantSku({
              expectedVersion,
              organizationId,
              productId,
              sku: row.text,
              variantId: row.id,
            })
          ),
        (row, result) => {
          onUpdated(result.configuration, result.product);
          setDrafts((current) => withoutDraft(current, row.id));
          forgetKept(row.id, row.text);
        }
      );
      setIsPending(false);
      if (run.failed === null) {
        // with nothing to send there was no answer
        if (toSave.length > 0) {
          noteSend(productId, "sku", "saved");
        }
        setOutcome({
          kind: "saved",
          text: savedSectionText(run.changed, "SKU salvo.", "SKUs salvos."),
        });
      } else if (isDuplicateSkuError(run.failed.error)) {
        noteSend(productId, "sku", "refused");
        saveFocus.forget();
        setFieldError({
          text: duplicateSkuMessage(run.failed.row.text),
          variantId: run.failed.row.id,
        });
      } else {
        const text = variantSkuErrorMessage(run.failed.error);
        const inDoubt = isVariantWriteInDoubt(run.failed.error);
        noteSend(productId, "sku", inDoubt ? { said: text } : "refused");
        setOutcome({
          kind:
            rpcErrorCode(run.failed.error) === "CONFLICT" || inDoubt
              ? "conflict"
              : "error",
          text,
        });
      }
    },
    [
      configuration.productVersion,
      configuration.variants,
      drafts,
      isPending,
      noteSend,
      onUpdated,
      organizationId,
      productId,
      saveFocus,
      sendOwnWrite,
      tooLongRow,
    ]
  );

  return (
    <VariantSection
      help="Opcional. Não pode repetir. Deixe vazio para tirar."
      id="product-variant-sku"
      title={SKU_SECTION_TITLE}
      titleRef={sectionReload.focus.title}
    >
      <VariantSaveForm
        blockedBy={
          tooLongRow === undefined
            ? undefined
            : `${skuFieldId(tooLongRow.id)}-error`
        }
        buttonLabel={saveLabel}
        disabled={isPending}
        online={online}
        onSubmit={handleSubmit}
      >
        <ul aria-label={SKU_SECTION_TITLE} className="grid gap-3">
          {configuration.variants.map((variant, index) => (
            <li key={variant.id}>
              <SkuRow
                disabled={isPending}
                error={
                  fieldError?.variantId === variant.id
                    ? fieldError.text
                    : undefined
                }
                label={variantLabel(variant, index)}
                onChange={handleChange}
                saved={variant.sku ?? ""}
                text={texts[index] ?? ""}
                variant={variant}
              />
            </li>
          ))}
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
