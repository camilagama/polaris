import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
  ProductVariantOptionName,
} from "@polaris/contracts";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import ListPlusIcon from "lucide-react/dist/esm/icons/list-plus";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type FocusEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AddRowButton } from "@/lib/add-row-button";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { FieldLegend, FieldSet } from "@/ui/field";
import { FieldGroup } from "@/ui/field-group";
import { Label } from "@/ui/label";
import { ResultAlert } from "@/ui/result-notice";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { canManageBilling } from "../lib/billing-access";
import { useConnectionOnline } from "../lib/browser-connection";
import { useCurrentOrganization } from "../lib/current-organization";
import { focusLater } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import { rpcErrorCode } from "../lib/rpc-error";
import { SAVING_TEXT } from "../lib/save-text";
import { useHoldSwap } from "../lib/unsent-work";
import { SelectField } from "../sales/sale-fields";
import {
  LimitHelp,
  NearLimitNotice,
  useFreeableLine,
  useLimitFocus,
  useLimitHelp,
  useNearLimit,
} from "../subscription/limit-help";
import {
  isLimitReached,
  type LimitHelpView,
  limitHelpFor,
  planRoom,
} from "../subscription/limit-help-model";
import { samePriceText } from "../sales/last-prices-model";
import { useKeptFields } from "./kept-variant-fields";
import { useSendOwnWrite } from "./product-edit-version";
import {
  PRODUCT_OFFLINE_REASON_ID,
  useOnlineSubmit,
} from "./product-variant-parts";
import { ProductTextAreaField } from "./product-fields";
import { draftText } from "./product-variant-drafts";
import { listPriceFieldText } from "./product-variant-price-model";
import {
  type AddCombinationBlocker,
  ALL_COMBINATIONS_PRESENT,
  addAllCombinations,
  addAllCombinationsLabel,
  addCombinationReason,
  clearDefaultSkuLabel,
  clearedDefaultSkuNotice,
  combinationCap,
  emptyConfigurationDraft,
  isConfigurationDraftEmpty,
  isStockHistoryRefusal,
  isVariantWriteInDoubt,
  MAX_VARIANTS,
  missingCombinationCount,
  optionChoices,
  optionLabel,
  optionValueCountError,
  optionValueLengthError,
  optionValuesHint,
  overCapMessage,
  productOptionValues,
  SAVE_NEEDS_VALUES,
  type SaveBlocker,
  selectedOptionNames,
  typedDefaultReason,
  VARIANT_LIMIT_REACHED,
  type VariantConfigurationDraft,
  type VariantDraft,
  validateVariantDrafts,
  variantErrorMessage,
  variantSkuErrorMessage,
  visibleOptionValuesError,
} from "./product-variants-model";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { cn } from "@/lib/utils";

interface OptionCheckboxProps {
  checked: boolean;
  disabled: boolean;
  label: string;
  name: ProductVariantOptionName;
  onToggle: (name: ProductVariantOptionName, checked: boolean) => void;
}

function OptionCheckbox({
  checked,
  disabled,
  label,
  name,
  onToggle,
}: OptionCheckboxProps) {
  const handleChange = useCallback(
    (next: boolean) => onToggle(name, next),
    [name, onToggle]
  );
  return (
    <Label className="min-h-ctl-md">
      <Checkbox
        checked={checked}
        disabled={disabled}
        onCheckedChange={handleChange}
      />
      {label}
    </Label>
  );
}

interface OptionValuesFieldProps {
  disabled: boolean;
  lines: string;
  name: ProductVariantOptionName;
  onBlur: (name: ProductVariantOptionName) => void;
  onChange: (name: ProductVariantOptionName, value: string) => void;
  /** The field was left or a save was tried: only then does an empty field say a value is missing. */
  revealed: boolean;
}

function OptionValuesField({
  disabled,
  lines,
  name,
  onBlur,
  onChange,
  revealed,
}: OptionValuesFieldProps) {
  const handleChange = useCallback(
    (value: string) => onChange(name, value),
    [name, onChange]
  );
  const handleBlur = useCallback(() => onBlur(name), [name, onBlur]);
  // both carry a count rewritten while typing
  const recounted =
    optionValueLengthError(lines) ?? optionValueCountError(lines);
  return (
    <ProductTextAreaField
      className="[overflow-wrap:anywhere]"
      disabled={disabled}
      error={visibleOptionValuesError(lines, revealed) ?? undefined}
      errorLive={recounted ? "polite" : undefined}
      hint={optionValuesHint(lines)}
      id={`product-variant-values-${name}`}
      label={`Valores de ${optionLabel(name)}`}
      onBlur={handleBlur}
      onChange={handleChange}
      value={lines}
    />
  );
}

interface CombinationRowProps {
  index: number;
  isPending: boolean;
  onRemove: (index: number) => void;
  onValueChange: (
    index: number,
    name: ProductVariantOptionName,
    value: string
  ) => void;
  optionNames: ProductVariantOptionName[];
  optionValues: Record<ProductVariantOptionName, string[]>;
  productId: string;
  variant: VariantDraft;
}

function CombinationRow({
  index,
  isPending,
  onRemove,
  onValueChange,
  optionNames,
  optionValues,
  productId,
  variant,
}: CombinationRowProps) {
  const handleRemove = useCallback(() => onRemove(index), [index, onRemove]);
  const handleChange = useCallback(
    (name: ProductVariantOptionName) => (value: string) =>
      onValueChange(index, name, value),
    [index, onValueChange]
  );
  const labelId = `product-variant-${productId}-${index}-label`;
  return (
    <li>
      <FieldGroup aria-labelledby={labelId}>
        <div className="flex items-center justify-between gap-2">
          <span className={cn(SUPPORT_CLASS, "font-medium")} id={labelId}>
            Combinação {index + 1}
          </span>
          <Button
            aria-label={`Remover combinação ${index + 1}`}
            disabled={isPending}
            onClick={handleRemove}
            size="sm"
            type="button"
            variant="ghost"
          >
            Remover
          </Button>
        </div>
        <div className="grid gap-3 min-[30rem]:grid-cols-2">
          {optionNames.map((name) => (
            <SelectField
              disabled={isPending || optionValues[name].length === 0}
              id={`product-variant-${productId}-${index}-${name}`}
              key={name}
              label={optionLabel(name)}
              onChange={handleChange(name)}
              options={optionValues[name].map((option) => ({
                id: option,
                label: option,
              }))}
              placeholder="Escolha um valor"
              value={variant.values[name] ?? ""}
            />
          ))}
        </div>
      </FieldGroup>
    </li>
  );
}

interface AllCombinationsNoticeView {
  help: LimitHelpView | null;
  over: boolean;
  text: string;
}

function AllCombinationsNotice({
  notice,
}: {
  notice: AllCombinationsNoticeView | null;
}) {
  if (notice === null) {
    return null;
  }
  return (
    <Alert variant={notice.over ? "warning" : "default"}>
      {notice.over ? <TriangleAlertIcon aria-hidden="true" /> : null}
      <AlertDescription>
        {notice.text}
        <LimitHelp help={notice.help} shown={notice.help !== null} />
      </AlertDescription>
    </Alert>
  );
}

/** The warning that the limit is close and the refusal's help never go together: either one is on screen. */
function refusalIsShown(
  saveError: string | null,
  notice: AllCombinationsNoticeView | null
): boolean {
  return saveError === VARIANT_LIMIT_REACHED || (notice?.help ?? null) !== null;
}

const SAVE_VARIANTS_LABEL = "Salvar variantes";
const NO_CHANGE_AFTER_SAVE =
  "Depois de salvar, não dá para incluir, trocar nem remover combinações. SKU e preço podem mudar.";

/** A read that hangs falls back to the product's limit, as a failed one: the form waits for it with every field off. */
const PLAN_READ_TIMEOUT_MS = 5000;

/** The label may be longer than the window with a large font: the button grows in height instead of past the box. */
const WRAPPING_ACTION = "h-auto min-h-ctl-xl whitespace-normal py-1.5";

type PlanView = Awaited<ReturnType<typeof orpcClient.billing.readPlan>>;

async function readPlanIfAllowed(
  canManage: boolean,
  organizationId: string
): Promise<PlanView | null> {
  if (!canManage) {
    return null;
  }
  try {
    return await orpcClient.billing.readPlan(
      { organizationId },
      { signal: AbortSignal.timeout(PLAN_READ_TIMEOUT_MS) }
    );
  } catch {
    return null;
  }
}

/**
 * The plan is read at the tap: its room may have changed since the dialog opened.
 * The "Adicionar todas as combinações" button stays on during that read (only a save in flight turns it off): a disabled button drops the focus, and `add` already ignores a second tap. The input `busy` is only the save in flight; the `busy` the hook returns (`busy || isReadingPlan`, a save or the plan read) is what turns the rest off meanwhile: the option checkboxes, the value fields, each combination's selects and "Remover", "Adicionar combinação", "Limpar SKU da variante padrão" and "Salvar variantes".
 */
function useAllCombinations(input: {
  busy: boolean;
  canGenerate: boolean;
  onAdded: (variants: VariantDraft[]) => void;
  optionNames: ProductVariantOptionName[];
  optionValues: Record<ProductVariantOptionName, string[]>;
  organizationId: string;
  variants: VariantDraft[];
}) {
  const {
    busy,
    canGenerate,
    onAdded,
    optionNames,
    optionValues,
    organizationId,
    variants,
  } = input;
  const { billingSelfService, organization } = useCurrentOrganization();
  const [isReadingPlan, setIsReadingPlan] = useState(false);
  const [notice, setNotice] = useState<AllCombinationsNoticeView | null>(null);
  const missing = canGenerate
    ? missingCombinationCount(optionNames, optionValues, variants)
    : 0;
  const clearNotice = useCallback(() => setNotice(null), []);
  const add = useCallback(async () => {
    if (!canGenerate || busy || isReadingPlan) {
      return;
    }
    setNotice(null);
    const canManage = canManageBilling(billingSelfService, organization.role);
    setIsReadingPlan(canManage);
    const plan = await readPlanIfAllowed(canManage, organizationId);
    setIsReadingPlan(false);
    const cap = combinationCap(planRoom(plan));
    const result = addAllCombinations(optionNames, optionValues, variants, cap);
    if (result.kind === "added") {
      onAdded(result.variants);
    } else if (result.kind === "nothing_new") {
      setNotice({ help: null, over: false, text: ALL_COMBINATIONS_PRESENT });
    } else {
      setNotice({
        help:
          cap.source === "plan"
            ? limitHelpFor({
                billingSelfService,
                canManageBilling: canManage,
                plan,
                subject: "variants",
              })
            : null,
        over: true,
        text: overCapMessage(result.total, result.cap),
      });
    }
  }, [
    billingSelfService,
    busy,
    canGenerate,
    isReadingPlan,
    onAdded,
    optionNames,
    optionValues,
    organization.role,
    organizationId,
    variants,
  ]);
  return {
    add,
    busy: busy || isReadingPlan,
    clearNotice,
    missing,
    notice,
  };
}

interface ConfigurationFormProps {
  configuration: ProductVariantConfigurationReadModel;
  /** What was typed before the dialog closed by Esc, × or the step back; `null` starts empty. */
  draft: VariantConfigurationDraft | null;
  onConfigured: (
    configuration: ProductVariantConfigurationReadModel,
    product: ProductReadModel
  ) => void;
  onBlur?: ((event: FocusEvent<HTMLElement>) => void) | undefined;
  onConflict: () => void;
  onFocus?: (() => void) | undefined;
  /** Each change of what was typed for the product (`null` when nothing is), for the dialog to keep it while closed. */
  onDraftChange: (
    productId: string,
    draft: VariantConfigurationDraft | null
  ) => void;
  /** The SKU of the default variant was cleared from the warning: the configuration that came back. */
  onSkuCleared: (
    configuration: ProductVariantConfigurationReadModel,
    product: ProductReadModel
  ) => void;
  organizationId: string;
  product: ProductReadModel;
}

const noOptionsSentenceId = (productId: string) =>
  `product-variant-no-options-${productId}`;
const addReasonId = (productId: string) =>
  `product-variant-add-reason-${productId}`;
const addButtonId = (productId: string) =>
  `product-variant-add-combination-${productId}`;
const defaultSkuSentenceId = (productId: string) =>
  `product-variant-default-sku-${productId}`;
const noCombinationsSentenceId = (productId: string) =>
  `product-variant-no-combinations-${productId}`;
const notUniqueSentenceId = (productId: string) =>
  `product-variant-not-unique-${productId}`;
const saveReasonId = (productId: string) =>
  `product-variant-save-reason-${productId}`;
const saveWarningId = (productId: string) =>
  `product-variant-save-warning-${productId}`;

/** The sentence already on screen that says why the save is off; the one under the buttons is only for a row missing a value. `invalidOptions` are the fields whose error is on screen. */
function saveDescribedBy(
  blocker: SaveBlocker,
  productId: string,
  invalidOptions: ProductVariantOptionName[]
): string {
  if (blocker === "invalid_values") {
    // an empty field that was not left yet says nothing: the sentence under "Adicionar combinação" is the one on screen
    return invalidOptions.length === 0
      ? addReasonId(productId)
      : invalidOptions
          .map((name) => `product-variant-values-${name}-error`)
          .join(" ");
  }
  const sentences: Record<Exclude<SaveBlocker, "invalid_values">, string> = {
    default_sku: defaultSkuSentenceId(productId),
    incomplete: saveReasonId(productId),
    no_combinations: noCombinationsSentenceId(productId),
    no_options: noOptionsSentenceId(productId),
    not_unique: notUniqueSentenceId(productId),
    too_many: addReasonId(productId),
  };
  return sentences[blocker];
}

function useTypedDefaultReason(
  variant: ProductVariantConfigurationReadModel["variants"][number] | undefined
): string | null {
  const kept = useKeptFields();
  if (variant === undefined) {
    return null;
  }
  const price = listPriceFieldText(variant.listPrice);
  const sku = variant.sku ?? "";
  return typedDefaultReason({
    price: !samePriceText(
      draftText(kept.price ?? {}, variant.id, price).trim(),
      price
    ),
    sku: draftText(kept.sku ?? {}, variant.id, sku) !== sku,
  });
}

/**
 * The one cause "Salvar variantes" points to while it is off (`saveButtonAria` adds the warning after it): no option
 * checked and the saved SKU come before what was typed, which comes before what the combinations miss. `sentence` is
 * the one written under the buttons.
 */
function saveOffView({
  blocker,
  invalidOptions,
  productId,
  typedReason,
}: {
  blocker: SaveBlocker | null;
  invalidOptions: ProductVariantOptionName[];
  productId: string;
  typedReason: string | null;
}): { describedBy: string | undefined; sentence: string } {
  if (
    typedReason !== null &&
    blocker !== "no_options" &&
    blocker !== "default_sku"
  ) {
    return { describedBy: saveReasonId(productId), sentence: typedReason };
  }
  return {
    describedBy:
      blocker === null
        ? undefined
        : saveDescribedBy(blocker, productId, invalidOptions),
    sentence: SAVE_NEEDS_VALUES,
  };
}

/** Off for a reason (aria-disabled, so it stays reachable and reads why); nothing at all when it can go through. */
function offReason(describedBy: string | undefined) {
  return describedBy === undefined
    ? {}
    : { "aria-describedby": describedBy, "aria-disabled": true as const };
}

/** The cause that holds "Salvar variantes" is read before the warning; a button that is really disabled reads neither. */
function saveButtonAria({
  busy,
  online,
  productId,
  reason,
}: {
  busy: boolean;
  online: boolean;
  productId: string;
  reason: string | undefined;
}) {
  const offline = connectionControlProps(online, PRODUCT_OFFLINE_REASON_ID);
  const cause = offline["aria-describedby"] ?? reason;
  const warning = saveWarningId(productId);
  const all = cause === undefined ? warning : `${cause} ${warning}`;
  return {
    ...offReason(reason),
    ...offline,
    "aria-describedby": busy ? undefined : all,
  };
}

/** The sentence the "Adicionar todas as combinações" button points to while it is off: the same ones the single add already shows. */
function addAllDescribedBy(
  blocker: AddCombinationBlocker | null,
  canGenerate: boolean,
  productId: string
): string | undefined {
  if (canGenerate || blocker === null) {
    return undefined;
  }
  return blocker === "no_options"
    ? noOptionsSentenceId(productId)
    : addReasonId(productId);
}

interface AddCombinationRowProps {
  blocker: AddCombinationBlocker | null;
  busy: boolean;
  onAdd: () => void;
  productId: string;
  reason: string | null;
}

/** Off for a reason (aria-disabled, so it stays reachable and reads why): written under it, or, with no option checked, the sentence at the top that the button points to; only the save in flight turns it really off. */
function AddCombinationRow({
  blocker,
  busy,
  onAdd,
  productId,
  reason,
}: AddCombinationRowProps) {
  const reasonId = addReasonId(productId);
  const blocked = blocker !== null && !busy;
  let describedBy: string | undefined;
  if (blocked) {
    describedBy = reason === null ? noOptionsSentenceId(productId) : reasonId;
  }
  return (
    <>
      <AddRowButton
        aria-describedby={describedBy}
        aria-disabled={blocked ? true : undefined}
        disabled={busy}
        id={addButtonId(productId)}
        onClick={blocker === null ? onAdd : undefined}
      >
        Adicionar combinação
      </AddRowButton>
      {blocked && reason !== null ? (
        <p className={SUPPORT_CLASS} id={reasonId}>
          {reason}
        </p>
      ) : null}
    </>
  );
}

/** The first configuration of the options and of the sellable combinations of a product. */
export function ProductVariantConfigurationForm({
  configuration,
  draft,
  onBlur,
  onConflict,
  onConfigured,
  onDraftChange,
  onFocus,
  onSkuCleared,
  organizationId,
  product,
}: ConfigurationFormProps) {
  const initial = draft ?? emptyConfigurationDraft;
  const [selectedOptions, setSelectedOptions] = useState<
    ProductVariantOptionName[]
  >(initial.selectedOptions);
  const [valueLines, setValueLines] = useState(initial.valueLines);
  const [variants, setVariants] = useState<VariantDraft[]>(initial.variants);
  const [isPending, setIsPending] = useState(false);
  const online = useConnectionOnline();
  const [saveError, setSaveError] = useState<string | null>(null);
  // the options whose field was left, or that a tried save reached: only these say "a value is missing"
  const [revealedOptions, setRevealedOptions] = useState<
    ProductVariantOptionName[]
  >([]);
  // the plan's limit refused the save (L1 of the corte 1.6): the way to the Pro goes with the text, which takes the focus
  const limitHelp = useLimitHelp();
  const sendOwnWrite = useSendOwnWrite();
  const saveErrorRef = useRef<HTMLDivElement>(null);
  const focusSaveError = useLimitFocus(saveErrorRef);
  // a save swaps this form for the saved variants, so the warning is read once; the list behind the dialog reads its own
  const nearLimit = useNearLimit("variants");
  const freeableLine = useFreeableLine();
  // a failure of the warning's button, said under the warning
  const [clearError, setClearError] = useState<string | null>(null);
  // the buttons are off while the command runs, which drops the focus on the page: the failure takes it
  const clearErrorRef = useRef<HTMLDivElement>(null);
  const focusClearError = useLimitFocus(clearErrorRef);
  // what the warning's button did, said after it: the SKU that was erased
  const [clearedNotice, setClearedNotice] = useState<string | null>(null);
  // picked options, typed values or combinations that were not saved yet
  const unsaved = !isConfigurationDraftEmpty({
    selectedOptions,
    valueLines,
    variants,
  });
  useHoldSwap(unsaved, SAVE_VARIANTS_LABEL);
  // the dialog keeps what was typed while it is closed by Esc, × or the step back, as it keeps the data
  useEffect(() => {
    onDraftChange(
      product.id,
      unsaved ? { selectedOptions, valueLines, variants } : null
    );
  }, [
    onDraftChange,
    product.id,
    selectedOptions,
    unsaved,
    valueLines,
    variants,
  ]);
  const optionNames = selectedOptionNames(selectedOptions);
  const optionValues = productOptionValues(valueLines);
  const defaultVariant = configuration.variants.find(
    (variant) => variant.isDefault
  );
  const defaultVariantHasSku =
    defaultVariant !== undefined && defaultVariant.sku !== null;
  const defaultSku = defaultVariant?.sku ?? null;
  const typedReason = useTypedDefaultReason(defaultVariant);
  const validation = validateVariantDrafts(
    optionNames,
    optionValues,
    variants,
    defaultVariantHasSku
  );
  const handleAllCombinationsAdded = useCallback((next: VariantDraft[]) => {
    setVariants(next);
    setSaveError(null);
  }, []);
  const allCombinations = useAllCombinations({
    busy: isPending,
    canGenerate: validation.canGenerate,
    onAdded: handleAllCombinationsAdded,
    optionNames,
    optionValues,
    organizationId,
    variants,
  });
  const { busy, clearNotice: clearGenerateNotice } = allCombinations;

  const addReason = addCombinationReason(validation.addBlocker);
  const addAllReason = addAllDescribedBy(
    validation.addBlocker,
    validation.canGenerate || isPending,
    product.id
  );
  const saveOff = saveOffView({
    blocker: validation.saveBlocker,
    invalidOptions: validation.invalidOptions.filter(
      (name) =>
        visibleOptionValuesError(
          valueLines[name],
          revealedOptions.includes(name)
        ) !== null
    ),
    productId: product.id,
    typedReason,
  });
  // one reason at a time, and the missing connection comes before all of them
  const saveReason = busy || !online ? undefined : saveOff.describedBy;

  const handleOptionValuesBlur = useCallback(
    (name: ProductVariantOptionName) =>
      setRevealedOptions((current) =>
        current.includes(name) ? current : [...current, name]
      ),
    []
  );

  const handleToggleOption = useCallback(
    (name: ProductVariantOptionName, isSelected: boolean) => {
      // a field that opens (or opens again) is empty by the look of it, not by a mistake: it starts quiet
      setRevealedOptions((current) =>
        current.filter((option) => option !== name)
      );
      setSelectedOptions((current) => {
        if (isSelected) {
          return current.includes(name) ? current : [...current, name];
        }
        return current.filter((option) => option !== name);
      });
      setVariants((current) =>
        current.map((variant) => {
          const values = { ...variant.values };
          if (isSelected) {
            values[name] = "";
          } else {
            delete values[name];
          }
          return { values };
        })
      );
      setSaveError(null);
      setClearedNotice(null);
      clearGenerateNotice();
    },
    [clearGenerateNotice]
  );

  const handleValueLinesChange = useCallback(
    (name: ProductVariantOptionName, value: string) => {
      setValueLines((current) => ({ ...current, [name]: value }));
      setSaveError(null);
      clearGenerateNotice();
    },
    [clearGenerateNotice]
  );

  // the index of the new row is only known after the render that draws it, so the focus leaves from an effect, not from the tap
  const focusNewRow = useRef<boolean>(false);
  // a layout effect: a passive one, left pending by an earlier commit, runs after a tap that came in between and
  // spends the request before the new row is drawn
  useLayoutEffect(() => {
    if (!focusNewRow.current) {
      return;
    }
    focusNewRow.current = false;
    const [firstField] = optionNames;
    if (firstField) {
      const id = `product-variant-${product.id}-${variants.length - 1}-${firstField}`;
      focusLater(() => document.getElementById(id)?.focus());
    }
  });

  const handleAddCombination = useCallback(() => {
    if (!validation.canAdd) {
      return;
    }
    const values: VariantDraft["values"] = {};
    for (const name of optionNames) {
      values[name] = "";
    }
    setVariants((current) => [...current, { values }]);
    setSaveError(null);
    clearGenerateNotice();
    focusNewRow.current = true;
  }, [clearGenerateNotice, optionNames, validation.canAdd]);

  const handleValueChange = useCallback(
    (index: number, name: ProductVariantOptionName, value: string) => {
      setVariants((current) =>
        current.map((variant, variantIndex) => {
          if (variantIndex !== index) {
            return variant;
          }
          return { values: { ...variant.values, [name]: value } };
        })
      );
      setSaveError(null);
      clearGenerateNotice();
    },
    [clearGenerateNotice]
  );

  const handleRemoveCombination = useCallback(
    (index: number) => {
      setVariants((current) =>
        current.filter((_, variantIndex) => variantIndex !== index)
      );
      setSaveError(null);
      clearGenerateNotice();
      // the rows are keyed by position, so the focus would stay on the Remove that slid into this place (or fall to the body for the last one)
      const id = addButtonId(product.id);
      focusLater(() => document.getElementById(id)?.focus());
    },
    [clearGenerateNotice, product.id]
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      // the default variant leaves with the save, and what was typed in it would leave too
      const defaultBlocks = defaultVariantHasSku || typedReason !== null;
      if (!validation.canSubmit || defaultBlocks) {
        // a tried save says what is missing, at the fields, and takes the focus to the first of them
        setRevealedOptions(optionNames);
        const [firstInvalid] = validation.invalidOptions;
        if (!defaultBlocks && firstInvalid !== undefined) {
          focusLater(() =>
            document
              .getElementById(`product-variant-values-${firstInvalid}`)
              ?.focus()
          );
        }
        return;
      }

      setIsPending(true);
      setSaveError(null);
      try {
        const result = await sendOwnWrite(
          product.id,
          configuration.productVersion,
          () =>
            orpcClient.product.configureVariants({
              expectedVersion: configuration.productVersion,
              id: product.id,
              options: optionNames.map((name) => ({
                name,
                values: optionValues[name],
              })),
              organizationId,
              variants: variants.map((variant) => ({ values: variant.values })),
            })
        );
        // saved: nothing typed is left to keep
        onDraftChange(product.id, null);
        onConfigured(result.configuration, result.product);
      } catch (error: unknown) {
        setSaveError(variantErrorMessage(error));
        focusSaveError();
        if (isLimitReached(error)) {
          // nothing changed on the server: the form stays as typed, with the way to the Pro
          limitHelp.show("variants");
        } else if (
          // the stock history refusal is not stale data: the sentence and what was typed stay
          (rpcErrorCode(error) === "CONFLICT" &&
            !isStockHistoryRefusal(error)) ||
          isVariantWriteInDoubt(error)
        ) {
          onConflict();
        }
      } finally {
        setIsPending(false);
      }
    },
    [
      configuration.productVersion,
      defaultVariantHasSku,
      focusSaveError,
      limitHelp.show,
      onConflict,
      onConfigured,
      onDraftChange,
      optionNames,
      optionValues,
      organizationId,
      product.id,
      sendOwnWrite,
      typedReason,
      validation.canSubmit,
      validation.invalidOptions,
      variants,
    ]
  );

  const submit = useOnlineSubmit(online, handleSubmit);

  /** The warning's way out: the SKU of the default variant is cleared (saved empty), and its field takes the focus. */
  const handleClearDefaultSku = useCallback(async () => {
    if (!(defaultVariant && online) || isPending) {
      return;
    }
    const clearedSku = defaultVariant.sku;
    setIsPending(true);
    setClearError(null);
    setClearedNotice(null);
    try {
      const result = await sendOwnWrite(
        product.id,
        configuration.productVersion,
        () =>
          orpcClient.product.setVariantSku({
            expectedVersion: configuration.productVersion,
            organizationId,
            productId: product.id,
            sku: "",
            variantId: defaultVariant.id,
          })
      );
      onSkuCleared(result.configuration, result.product);
      if (clearedSku) {
        setClearedNotice(clearedDefaultSkuNotice(clearedSku));
      }
      focusLater(() =>
        document
          .getElementById(`product-variant-sku-${defaultVariant.id}`)
          ?.focus()
      );
    } catch (error: unknown) {
      setClearError(variantSkuErrorMessage(error));
      focusClearError();
      // the variants are read again and this form stays as it is: the message stays, and the warning is there to try again
      if (rpcErrorCode(error) === "CONFLICT" || isVariantWriteInDoubt(error)) {
        onConflict();
      }
    } finally {
      setIsPending(false);
    }
  }, [
    configuration.productVersion,
    defaultVariant,
    focusClearError,
    isPending,
    onConflict,
    online,
    onSkuCleared,
    organizationId,
    product.id,
    sendOwnWrite,
  ]);

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: focus and blur bubble from the fields and notices inside; the handlers only watch where the focus is, so the panel can bring it back when this form leaves
    <form
      className="grid gap-4 border-border border-t px-(--card-spacing) pt-4"
      noValidate
      onBlur={onBlur}
      onFocus={onFocus}
      onSubmit={submit}
    >
      <div className="grid gap-0.5">
        <h3 className="text-section">Opções e combinações</h3>
        <p className={cn(SUPPORT_CLASS, "text-pretty")}>
          Marque as opções e monte as combinações. Só salva ao tocar em Salvar
          variantes.
        </p>
      </div>
      {defaultVariantHasSku && selectedOptions.length > 0 ? (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription stacked>
            <span id={defaultSkuSentenceId(product.id)}>
              Limpe o SKU da variante padrão antes de configurar opções: a
              configuração a substitui.
            </span>
            <Button
              {...connectionControlProps(online, PRODUCT_OFFLINE_REASON_ID)}
              className="h-auto min-h-ctl-sm whitespace-normal py-1.5 text-start [overflow-wrap:anywhere]"
              disabled={busy}
              onClick={handleClearDefaultSku}
              size="sm"
              type="button"
              variant="outline"
            >
              {clearDefaultSkuLabel(defaultSku ?? "")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {clearedNotice ? (
        <Alert>
          <AlertDescription>{clearedNotice}</AlertDescription>
        </Alert>
      ) : null}
      {clearError ? (
        <ResultAlert ref={clearErrorRef} tone="error">
          {clearError}
        </ResultAlert>
      ) : null}

      <FieldSet>
        <FieldLegend variant="label">Opções do produto</FieldLegend>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {optionChoices.map(([name, label]) => (
            <OptionCheckbox
              checked={selectedOptions.includes(name)}
              disabled={busy}
              key={name}
              label={label}
              name={name}
              onToggle={handleToggleOption}
            />
          ))}
        </div>
      </FieldSet>

      {optionNames.length > 0 ? (
        <div className="grid gap-4 min-[30rem]:grid-cols-2">
          {optionNames.map((name) => (
            <OptionValuesField
              disabled={busy}
              key={name}
              lines={valueLines[name]}
              name={name}
              onBlur={handleOptionValuesBlur}
              onChange={handleValueLinesChange}
              revealed={revealedOptions.includes(name)}
            />
          ))}
        </div>
      ) : (
        <p
          className={cn(SUPPORT_CLASS, "text-pretty")}
          id={noOptionsSentenceId(product.id)}
        >
          Marque ao menos uma opção para começar.
        </p>
      )}

      <div className="flex items-start justify-between gap-x-3 gap-y-1">
        <div className="grid gap-0.5">
          <h3 className="text-section">Combinações vendáveis</h3>
          <p className={SUPPORT_CLASS}>
            Cada combinação leva um valor para cada opção marcada.
          </p>
        </div>
        <p
          aria-atomic="true"
          aria-live="polite"
          className={cn(SUPPORT_CLASS, "shrink-0")}
        >
          <span aria-hidden="true">
            {variants.length}/{MAX_VARIANTS}
          </span>
          <span className="sr-only">
            {variants.length} de {MAX_VARIANTS} combinações
          </span>
        </p>
      </div>

      <div className="grid gap-3">
        {variants.length > 0 ? (
          <ol className="grid gap-3">
            {variants.map((variant, index) => (
              <CombinationRow
                index={index}
                isPending={busy}
                // combinations have no identity before they are saved: the position is the key
                key={index}
                onRemove={handleRemoveCombination}
                onValueChange={handleValueChange}
                optionNames={optionNames}
                optionValues={optionValues}
                productId={product.id}
                variant={variant}
              />
            ))}
          </ol>
        ) : (
          <p
            className={SUPPORT_CLASS}
            id={noCombinationsSentenceId(product.id)}
          >
            Nenhuma combinação adicionada.
          </p>
        )}
        <AddCombinationRow
          blocker={validation.addBlocker}
          busy={busy}
          onAdd={handleAddCombination}
          productId={product.id}
          reason={addReason}
        />
      </div>

      {!validation.combinationsAreUnique && variants.length > 1 ? (
        <ResultAlert tone="error">
          <span id={notUniqueSentenceId(product.id)}>
            Cada combinação precisa ser única.
          </span>
        </ResultAlert>
      ) : null}
      <AllCombinationsNotice notice={allCombinations.notice} />
      {saveError ? (
        <Alert ref={saveErrorRef} tabIndex={-1} variant="destructive">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription>
            {saveError}
            <LimitHelp
              help={limitHelp.help}
              shown={saveError === VARIANT_LIMIT_REACHED}
            />
          </AlertDescription>
        </Alert>
      ) : null}

      <p
        className={cn(SUPPORT_CLASS, "text-pretty min-[30rem]:text-end")}
        id={saveWarningId(product.id)}
      >
        {NO_CHANGE_AFTER_SAVE}
      </p>
      <div className="flex flex-col gap-3 min-[30rem]:flex-row min-[30rem]:justify-end">
        <Button
          {...offReason(addAllReason)}
          className={WRAPPING_ACTION}
          disabled={isPending}
          onClick={validation.canGenerate ? allCombinations.add : undefined}
          size="xl"
          type="button"
          variant="outline"
        >
          <ListPlusIcon aria-hidden="true" data-icon="inline-start" />
          {addAllCombinationsLabel(allCombinations.missing)}
        </Button>
        <Button
          {...saveButtonAria({
            busy,
            online,
            productId: product.id,
            reason: saveReason,
          })}
          className={WRAPPING_ACTION}
          disabled={busy}
          size="xl"
          type="submit"
        >
          {isPending ? SAVING_TEXT : SAVE_VARIANTS_LABEL}
        </Button>
      </div>
      {saveReason === saveReasonId(product.id) ? (
        <p
          className={cn(SUPPORT_CLASS, "min-[30rem]:text-end")}
          id={saveReasonId(product.id)}
        >
          {saveOff.sentence}
        </p>
      ) : null}
      <NearLimitNotice
        freeable={freeableLine}
        hidden={refusalIsShown(saveError, allCombinations.notice)}
        view={nearLimit}
      />
    </form>
  );
}
