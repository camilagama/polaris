import type { CategoryReadModel, ProductReadModel } from "@polaris/contracts";
import {
  isBlankProductName,
  MAX_PRODUCT_DESCRIPTION_LENGTH,
  MAX_PRODUCT_NAME_LENGTH,
} from "@polaris/domain/catalog/product";
import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down";
import ChevronUpIcon from "lucide-react/dist/esm/icons/chevron-up";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { UNIT_COST_EXAMPLE, UNIT_COST_LABEL } from "@/lib/cost-field-text";
import { MORE_DETAILS_TEXT } from "@/lib/more-details-text";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/ui/collapsible";
import { FieldLegend, FieldSeparator, FieldSet } from "@/ui/field";
import { FieldGroup } from "@/ui/field-group";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { focusLater } from "../lib/focus";
import { formatQuantity } from "../lib/format";
import { isDraftChanged } from "../lib/unsent-work";
import { SelectField } from "../sales/sale-fields";
import { ProductTextAreaField, ProductTextField } from "./product-fields";
import {
  emptyOpeningDraft,
  PRODUCT_NAME_REQUIRED,
  type ProductOpeningDraft,
  validateOpening,
} from "./product-opening-model";

export interface ProductDraft extends ProductOpeningDraft {
  categoryId: string;
  description: string;
  name: string;
}

export const emptyDraft: ProductDraft = {
  ...emptyOpeningDraft,
  categoryId: "",
  description: "",
  name: "",
};

/** The data of a product as the form shows it, to edit or to compare with what was typed. */
export function productDraftOf(product: ProductReadModel): ProductDraft {
  return {
    ...emptyDraft,
    categoryId: product.categoryId ?? "",
    description: product.description ?? "",
    name: product.name,
  };
}

function withoutOuterSpaces(draft: ProductDraft): ProductDraft {
  return {
    ...draft,
    description: draft.description.trim(),
    name: draft.name.trim(),
  };
}

/**
 * Whether the data differ from what is saved (or from the empty form). A space at either end of the name or the
 * description is not a change: the server drops it.
 */
export function isProductDraftChanged(
  draft: ProductDraft,
  saved: ProductDraft
): boolean {
  return isDraftChanged(withoutOuterSpaces(draft), withoutOuterSpaces(saved));
}

/** The `<form>` of the product's data: the footer's button of the dialog submits it from any tab (`form=`). */
export const PRODUCT_FORM_ID = "product-form";

const DESCRIPTION_LIMIT_TEXT = `Até ${formatQuantity(MAX_PRODUCT_DESCRIPTION_LENGTH)} caracteres.`;
const DESCRIPTION_AT_LIMIT_TEXT = `Limite de ${formatQuantity(MAX_PRODUCT_DESCRIPTION_LENGTH)} caracteres; o que passar disso não entra.`;

const SECTION_CLASS = "col-span-full grid gap-4 md:grid-cols-2";

/** The choice that clears the category: the Select has no empty value of its own. */
const NO_CATEGORY = "none";

/**
 * Whether the data cannot be sent as typed: no name, or (only for a new product, the only one with a price and a
 * stock to say) a price, a quantity or a cost that does not read.
 */
export function productFormHasErrors(
  draft: ProductDraft,
  editing: boolean
): boolean {
  return (
    isBlankProductName(draft.name) ||
    (!editing && validateOpening(draft).value === null)
  );
}

interface ProductFormProps {
  categories: CategoryReadModel[];
  /** Counts the refusals of the chosen category: each one opens "Mais detalhes" and takes the focus to the category. */
  categoryRefusal: number;
  draft: ProductDraft;
  editing: boolean;
  onChange: (field: keyof ProductDraft, value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  /** A save was tried with errors: each field says its own. */
  showRequired: boolean;
}

/**
 * What the person finds without asking: the name and, for a new product, the price and the stock (the product in one
 * step, AC-24). The category and the description are under "Mais detalhes", open for an edit (where they are what
 * changes) and for a kept draft that already has them. The buttons are the dialog's.
 */
export function ProductForm({
  categories,
  categoryRefusal,
  draft,
  editing,
  onChange,
  onSubmit,
  showRequired,
}: ProductFormProps) {
  const [detailsOpen, setDetailsOpen] = useState(
    editing || draft.categoryId !== "" || draft.description !== ""
  );
  // a refusal of the category (the alert at the top says it) opens the details and puts the person on the category; the
  // count the form was born with is an older refusal, already handled
  const handledRefusal = useRef(categoryRefusal);
  useEffect(() => {
    if (categoryRefusal === handledRefusal.current) {
      return;
    }
    handledRefusal.current = categoryRefusal;
    setDetailsOpen(true);
    focusLater(() => document.getElementById("product-category")?.focus());
  }, [categoryRefusal]);
  const nameError =
    showRequired && isBlankProductName(draft.name)
      ? PRODUCT_NAME_REQUIRED
      : undefined;
  // only a new product has a price and a stock to say: an edit changes the name, the category and the description
  const opening = editing ? null : validateOpening(draft);
  const openingErrors = showRequired ? (opening?.errors ?? {}) : {};

  const handleName = useCallback(
    (value: string) => onChange("name", value),
    [onChange]
  );
  const handleListPrice = useCallback(
    (value: string) => onChange("listPrice", value),
    [onChange]
  );
  const handleQuantity = useCallback(
    (value: string) => onChange("quantity", value),
    [onChange]
  );
  const handleUnitCost = useCallback(
    (value: string) => onChange("unitCost", value),
    [onChange]
  );
  const descriptionAtLimit =
    draft.description.length >= MAX_PRODUCT_DESCRIPTION_LENGTH;
  const handleDescription = useCallback(
    (value: string) => onChange("description", value),
    [onChange]
  );
  const handleCategory = useCallback(
    (value: string) =>
      onChange("categoryId", value === NO_CATEGORY ? "" : value),
    [onChange]
  );

  const options = [
    { id: NO_CATEGORY, label: "Sem categoria" },
    ...categories
      .filter(
        (category) =>
          category.status === "active" || category.id === draft.categoryId
      )
      .map((category) => ({
        id: category.id,
        label: `${category.name}${category.status === "archived" ? " (arquivada)" : ""}`,
      })),
  ];
  const DetailsIcon = detailsOpen ? ChevronUpIcon : ChevronDownIcon;

  return (
    <form
      className="grid gap-4 md:grid-cols-2"
      id={PRODUCT_FORM_ID}
      noValidate
      onSubmit={onSubmit}
    >
      <FieldSet className={SECTION_CLASS}>
        <FieldLegend>Produto</FieldLegend>
        <ProductTextField
          className="col-span-full"
          error={nameError}
          id="product-name"
          label="Nome do produto"
          maxLength={MAX_PRODUCT_NAME_LENGTH}
          onChange={handleName}
          value={draft.name}
        />
      </FieldSet>
      <FieldSeparator />
      {editing ? null : (
        <>
          <FieldSet className={SECTION_CLASS}>
            <FieldLegend>Preço e estoque</FieldLegend>
            <ProductTextField
              addon="R$"
              error={openingErrors.listPrice}
              id="product-list-price"
              inputMode="decimal"
              label="Preço de tabela"
              onChange={handleListPrice}
              optional
              placeholder="Ex.: 49,90"
              value={draft.listPrice}
            />
            <ProductTextField
              className="md:col-start-1"
              error={openingErrors.quantity}
              hint="Deixe vazio se ainda não tem estoque ou se vai criar variantes (tamanho, cor)."
              id="product-quantity"
              inputMode="numeric"
              label="Quantos você tem agora"
              onChange={handleQuantity}
              value={draft.quantity}
            />
            <ProductTextField
              addon="R$"
              error={openingErrors.unitCost}
              id="product-unit-cost"
              inputMode="decimal"
              label={UNIT_COST_LABEL}
              onChange={handleUnitCost}
              optional
              placeholder={UNIT_COST_EXAMPLE}
              value={draft.unitCost}
            />
          </FieldSet>
          <FieldSeparator />
        </>
      )}
      {/* the trigger names the section: a named group around it would be read twice */}
      <Collapsible
        className="col-span-full gap-4 p-0"
        onOpenChange={setDetailsOpen}
        open={detailsOpen}
        render={<FieldGroup role="none" />}
      >
        <CollapsibleTrigger
          className="h-auto min-h-ctl-lg w-full justify-between whitespace-normal px-3 text-left"
          render={<Button type="button" variant="ghost" />}
        >
          {MORE_DETAILS_TEXT}
          <span className={cn("ms-auto font-normal", SUPPORT_CLASS)}>
            categoria e descrição
          </span>
          <DetailsIcon aria-hidden="true" data-icon="inline-end" />
        </CollapsibleTrigger>
        {/* kept mounted while closed: what was typed in it survives closing and opening */}
        <CollapsiblePanel className="px-3 pb-3" keepMounted>
          <div className={SECTION_CLASS}>
            <SelectField
              id="product-category"
              label="Categoria"
              onChange={handleCategory}
              options={options}
              placeholder="Sem categoria"
              value={draft.categoryId === "" ? NO_CATEGORY : draft.categoryId}
            />
            {/* always in the tree, so the limit is read once when it appears */}
            <p className="sr-only" role="status">
              {descriptionAtLimit ? DESCRIPTION_AT_LIMIT_TEXT : ""}
            </p>
            <ProductTextAreaField
              className="col-span-full"
              hint={
                descriptionAtLimit
                  ? DESCRIPTION_AT_LIMIT_TEXT
                  : DESCRIPTION_LIMIT_TEXT
              }
              id="product-description"
              label="Descrição"
              maxLength={MAX_PRODUCT_DESCRIPTION_LENGTH}
              onChange={handleDescription}
              optional
              value={draft.description}
            />
          </div>
        </CollapsiblePanel>
      </Collapsible>
      {editing ? null : (
        <p className={cn("col-span-full", SUPPORT_CLASS)}>
          Variantes (tamanho, cor), SKU e fotos ficam nas abas do produto depois
          de salvar.
        </p>
      )}
    </form>
  );
}
