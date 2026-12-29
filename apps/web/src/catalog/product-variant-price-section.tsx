import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import { type FormEvent, useCallback, useState } from "react";
import { cn } from "@/lib/utils";
import { Button, WRAPPING_LINK_CLASS } from "@/ui/button";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useConnectionOnline } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import { commonOrInDoubtMessage, rpcErrorCode } from "../lib/rpc-error";
import { useHoldSwap } from "../lib/unsent-work";
import { useKeptFieldDrafts } from "./kept-variant-fields";
import { useSendOwnWrite } from "./product-edit-version";
import { ProductTextField } from "./product-fields";
import {
  changedIds,
  draftText,
  savedSectionText,
  saveOneAfterAnother,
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
  listPriceFieldText,
  listPriceFromField,
} from "./product-variant-price-model";
import {
  isVariantWriteInDoubt,
  type ProductVariantReadModel,
  VARIANTS_CHANGED_TEXT,
  variantLabel,
} from "./product-variants-model";

const PRICE_SECTION_TITLE = "Preço de tabela das variantes";

const INVALID_PRICE = "Informe um valor em reais, como 59,90.";
const COPIED_PRICE = "Preço copiado. Toque em “Salvar preços” para gravar.";
const COPY_REASON_ID = "product-variant-price-copy-reason";

export function priceErrorMessage(error: unknown): string {
  const head = commonOrInDoubtMessage(error, undefined);
  if (head !== undefined) {
    return head;
  }
  const code = rpcErrorCode(error);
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

interface CopyFirstPriceProps {
  copied: boolean;
  disabled: boolean;
  hasFirstPrice: boolean;
  onCopy: () => void;
}

/** The status region stays mounted while empty, so a screen reader announces the text that arrives in it. */
function CopyFirstPrice({
  copied,
  disabled,
  onCopy,
  hasFirstPrice,
}: CopyFirstPriceProps) {
  const blocked = !(hasFirstPrice || disabled);
  return (
    <div className="grid justify-items-start gap-2">
      <Button
        aria-describedby={blocked ? COPY_REASON_ID : undefined}
        aria-disabled={blocked || undefined}
        className={WRAPPING_LINK_CLASS}
        disabled={disabled}
        onClick={hasFirstPrice ? onCopy : undefined}
        size="sm"
        type="button"
        variant="outline"
      >
        Usar este preço em todas
      </Button>
      {blocked ? (
        <p className={cn(SUPPORT_CLASS, "text-pretty")} id={COPY_REASON_ID}>
          Preencha o preço da primeira variante.
        </p>
      ) : null}
      <p
        className={copied ? cn(SUPPORT_CLASS, "text-pretty") : "sr-only"}
        role="status"
      >
        {copied ? COPIED_PRICE : null}
      </p>
    </div>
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
  const sendOwnWrite = useSendOwnWrite();
  const noteSend = useNoteSend();
  const online = useConnectionOnline();
  const [isPending, setIsPending] = useState(false);
  const [outcome, setOutcome] = useState<VariantSaveOutcome | null>(null);
  const sectionReload = useSectionReload(onReload, outcome, setOutcome);
  const saveFocus = useSaveFocus(isPending, sectionReload.focus.title);
  const [invalidIds, setInvalidIds] = useState<string[]>([]);
  const rows = configuration.variants.map((variant) => ({
    id: variant.id,
    saved: listPriceFieldText(variant.listPrice),
  }));
  const [drafts, setDrafts, forgetKept] = useKeptFieldDrafts(
    productId,
    "price",
    rows
  );
  const changed = changedIds(drafts, rows);
  // typed texts that differ from the saved prices are unsent (a save puts the saved text back)
  const saveLabel =
    configuration.variants.length === 1 ? "Salvar preço" : "Salvar preços";
  useHoldSwap(changed.length > 0, saveLabel);
  const texts = rows.map((row) => draftText(drafts, row.id, row.saved));
  const firstText = texts[0] ?? "";
  const [copiedText, setCopiedText] = useState<string | null>(null);
  // a new read of the variants can put other prices in the fields: the notice only stands while all hold the copy
  const copied =
    copiedText !== null && texts.every((text) => text === copiedText);

  const handleChange = useCallback(
    (variantId: string, saved: string, text: string) => {
      setDrafts((current) => withDraft(current, variantId, saved, text));
      setInvalidIds((current) => current.filter((id) => id !== variantId));
      setOutcome(null);
      setCopiedText(null);
    },
    []
  );

  const handleCopy = useCallback(() => {
    setDrafts((current) =>
      configuration.variants.reduce(
        (next, variant) =>
          withDraft(
            next,
            variant.id,
            listPriceFieldText(variant.listPrice),
            firstText
          ),
        current
      )
    );
    setInvalidIds([]);
    setOutcome(null);
    setCopiedText(firstText);
  }, [configuration.variants, firstText]);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (isPending) {
        return;
      }
      setCopiedText(null);
      const toSave = configuration.variants.flatMap((variant) => {
        const saved = listPriceFieldText(variant.listPrice);
        const text = draftText(drafts, variant.id, saved);
        return text === saved
          ? []
          : [{ id: variant.id, listPrice: listPriceFromField(text), text }];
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
          sendOwnWrite(productId, expectedVersion, () =>
            orpcClient.product.setVariantListPrice({
              expectedVersion,
              listPrice: row.listPrice ?? null,
              organizationId,
              productId,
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
          noteSend(productId, "price", "saved");
        }
        setOutcome({
          kind: "saved",
          text: savedSectionText(run.changed, "Preço salvo.", "Preços salvos."),
        });
      } else {
        const text = priceErrorMessage(run.failed.error);
        const inDoubt = isVariantWriteInDoubt(run.failed.error);
        noteSend(productId, "price", inDoubt ? { said: text } : "refused");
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
      forgetKept,
      isPending,
      noteSend,
      onUpdated,
      organizationId,
      productId,
      saveFocus,
      sendOwnWrite,
      setDrafts,
    ]
  );

  return (
    <VariantSection
      help="Opcional. Sugere o valor na venda. Deixe vazio para tirar."
      id="product-variant-price"
      title={PRICE_SECTION_TITLE}
      titleRef={sectionReload.focus.title}
    >
      <VariantSaveForm
        buttonLabel={saveLabel}
        disabled={isPending}
        online={online}
        onSubmit={handleSubmit}
      >
        <ul aria-label={PRICE_SECTION_TITLE} className="grid gap-3">
          {configuration.variants.map((variant, index) => {
            const saved = listPriceFieldText(variant.listPrice);
            const text = draftText(drafts, variant.id, saved);
            return (
              <li className="grid gap-2" key={variant.id}>
                <PriceRow
                  disabled={isPending}
                  // a new read can put a valid price in a refused field: the sentence stays only with the invalid text
                  invalid={
                    invalidIds.includes(variant.id) &&
                    listPriceFromField(text) === undefined
                  }
                  label={variantLabel(variant, index)}
                  onChange={handleChange}
                  saved={saved}
                  text={text}
                  variant={variant}
                />
                {index === 0 && configuration.variants.length > 1 ? (
                  <CopyFirstPrice
                    copied={copied}
                    disabled={isPending}
                    hasFirstPrice={
                      typeof listPriceFromField(firstText) === "string"
                    }
                    onCopy={handleCopy}
                  />
                ) : null}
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
