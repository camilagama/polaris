import type {
  ProductVariantConfigurationReadModel,
  ProductVariantOptionName,
} from "@polaris/contracts";
import {
  MAX_PRODUCT_OPTION_VALUE_LENGTH,
  MAX_PRODUCT_VARIANTS,
  MAX_PRODUCT_VARIANT_SKU_LENGTH,
} from "@polaris/domain/catalog/product";
import { DEFAULT_VARIANT_TEXT } from "../lib/default-variant-text";
import { formatQuantity } from "../lib/format";
import {
  ACCESS_DENIED_TEXT,
  commonOrInDoubtMessage,
  isDirectWriteInDoubt,
  rpcErrorCode,
  rpcErrorReason,
} from "../lib/rpc-error";
import { isLimitReached } from "../subscription/limit-help-model";
import { CATALOG_UNAVAILABLE_TEXT } from "./product-errors";

/* What the variants panel decides without drawing: the option names, the values typed one per line, the
   validation of the combinations and the sentences of its errors. */

export const MAX_VARIANTS = MAX_PRODUCT_VARIANTS;
/** The `max` of `options[].values` in the contract of `configureVariants`, which refuses more without saying which field. */
const MAX_OPTION_VALUES = 50;

export const optionChoices: ReadonlyArray<
  readonly [ProductVariantOptionName, string]
> = [
  ["model", "Modelo"],
  ["color", "Cor"],
  ["size", "Tamanho"],
];

const emptyValueLines: Record<ProductVariantOptionName, string> = {
  color: "",
  model: "",
  size: "",
};

const optionValueLineBreak = /\r?\n/;

export interface VariantDraft {
  values: Partial<Record<ProductVariantOptionName, string | undefined>>;
}

/**
 * What was picked and typed in the first configuration of the options and not saved yet. The dialog's Esc, × and step
 * back keep it in memory for the next opening of the same product, as the data; "Cancelar" and the save drop it.
 */
export interface VariantConfigurationDraft {
  selectedOptions: ProductVariantOptionName[];
  valueLines: Record<ProductVariantOptionName, string>;
  variants: VariantDraft[];
}

export const emptyConfigurationDraft: VariantConfigurationDraft = {
  selectedOptions: [],
  valueLines: emptyValueLines,
  variants: [],
};

/** Whether anything was picked or typed: a draft with nothing in it is not work to keep. */
export function isConfigurationDraftEmpty(
  draft: VariantConfigurationDraft
): boolean {
  return (
    draft.selectedOptions.length === 0 &&
    draft.variants.length === 0 &&
    Object.values(draft.valueLines).every((lines) => lines === "")
  );
}

export type ProductVariantReadModel =
  ProductVariantConfigurationReadModel["variants"][number];

export function optionLabel(name: ProductVariantOptionName): string {
  return optionChoices.find(([optionName]) => optionName === name)?.[1] ?? name;
}

/** "Cor: Azul · Tamanho: M" for a configured variant; `DEFAULT_VARIANT_TEXT` for the one every product starts with. */
export function variantLabel(
  variant: ProductVariantReadModel,
  index: number
): string {
  if (variant.isDefault && variant.values.length === 0) {
    return DEFAULT_VARIANT_TEXT;
  }
  return (
    variant.values
      .map(
        (value) => `${optionLabel(value.optionName)}: ${value.optionValueName}`
      )
      .join(" · ") || `Variante ${index + 1}`
  );
}

export function parseOptionValues(lines: string): string[] {
  return lines
    .split(optionValueLineBreak)
    .map((value) => value.trim())
    .filter(Boolean);
}

const ONE_PER_LINE_HINT =
  "Um valor por linha. Maiúsculas e minúsculas ficam como você digitar.";

const valueSeparator = /[,;]/;
// a lone comma between two digits is a decimal number ("1,5 L"), not a list
const soleDecimalComma = /^[^,;]*\d,\d[^,;]*$/;

function looksLikeSeveralValues(value: string): boolean {
  return valueSeparator.test(value) && !soleDecimalComma.test(value);
}

/** The help under the field of values. It warns and nothing else: the line is still read as one value. */
export function optionValuesHint(lines: string): string {
  const value = parseOptionValues(lines).find(looksLikeSeveralValues);
  return value === undefined
    ? ONE_PER_LINE_HINT
    : `“${value}” vai virar um valor só. Para serem valores separados, escreva um em cada linha.`;
}

/** Counted in code points, like the domain: an emoji is one character, not the two UTF-16 units of `.length`. */
function characterCount(text: string): number {
  return [...text].length;
}

/** The SKU over its limit, said at the field with the count of now; `null` within it. The domain trims it first. */
export function skuLengthError(sku: string): string | null {
  const count = characterCount(sku.trim());
  return count > MAX_PRODUCT_VARIANT_SKU_LENGTH
    ? `Use até ${MAX_PRODUCT_VARIANT_SKU_LENGTH} caracteres. Agora são ${formatQuantity(count)}.`
    : null;
}

function hasTooLongOptionValue(values: string[]): boolean {
  return values.some(
    (value) => characterCount(value) > MAX_PRODUCT_OPTION_VALUE_LENGTH
  );
}

const SHOWN_LONG_LINES = 3;

function listedLines(lines: number[]): string {
  const shown = lines.slice(0, SHOWN_LONG_LINES);
  const rest = lines.length - shown.length;
  if (rest > 0) {
    return `${shown.join(", ")} e mais ${formatQuantity(rest)}`;
  }
  return shown.length > 1
    ? `${shown.slice(0, -1).join(", ")} e ${shown.at(-1)}`
    : `${shown[0]}`;
}

/** The lines of the textarea over the limit, by the number the person sees (blank lines count); `null` within it. */
export function optionValueLengthError(lines: string): string | null {
  const counts = lines
    .split(optionValueLineBreak)
    .map((line) => characterCount(line.trim()));
  const tooLong = counts.flatMap((count, index) =>
    count > MAX_PRODUCT_OPTION_VALUE_LENGTH ? [index + 1] : []
  );
  const [only] = tooLong;
  if (only === undefined) {
    return null;
  }
  const prefix = `Use até ${MAX_PRODUCT_OPTION_VALUE_LENGTH} caracteres por valor.`;
  return tooLong.length === 1
    ? `${prefix} A linha ${only} tem ${formatQuantity(counts[only - 1] ?? 0)}.`
    : `${prefix} As linhas ${listedLines(tooLong)} passam de ${MAX_PRODUCT_OPTION_VALUE_LENGTH}.`;
}

/** The option with more values than the save takes, said at the field with the count of now; `null` within it. */
export function optionValueCountError(lines: string): string | null {
  const count = parseOptionValues(lines).length;
  return count > MAX_OPTION_VALUES
    ? `Use até ${MAX_OPTION_VALUES} valores por opção. Agora são ${formatQuantity(count)}.`
    : null;
}

function hasRepeatedOptionValue(values: string[]): boolean {
  return (
    new Set(values.map((value) => value.toLowerCase())).size !== values.length
  );
}

function hasInvalidOptionValue(values: string[]): boolean {
  return (
    hasTooLongOptionValue(values) ||
    values.length > MAX_OPTION_VALUES ||
    hasRepeatedOptionValue(values)
  );
}

export function optionValuesError(lines: string): string | null {
  const values = parseOptionValues(lines);
  if (values.length === 0) {
    return "Informe ao menos um valor, um por linha.";
  }
  const overLimit =
    optionValueLengthError(lines) ?? optionValueCountError(lines);
  if (overLimit) {
    return overLimit;
  }
  return hasRepeatedOptionValue(values)
    ? "Remova valores repetidos nesta opção."
    : null;
}

/**
 * What the field of an option says. A field that was only just opened is empty by the look of it, not by a mistake of
 * the person: the "empty" error waits until the field was left or a save was tried (`revealed`). The errors of what
 * was typed (over the limit, repeated) always show, because the person already typed.
 */
export function visibleOptionValuesError(
  lines: string,
  revealed: boolean
): string | null {
  if (!revealed && parseOptionValues(lines).length === 0) {
    return null;
  }
  return optionValuesError(lines);
}

export function selectedOptionNames(
  selectedOptions: ProductVariantOptionName[]
): ProductVariantOptionName[] {
  return optionChoices
    .map(([name]) => name)
    .filter((name) => selectedOptions.includes(name));
}

export function productOptionValues(
  valueLines: Record<ProductVariantOptionName, string>
): Record<ProductVariantOptionName, string[]> {
  return {
    color: parseOptionValues(valueLines.color),
    model: parseOptionValues(valueLines.model),
    size: parseOptionValues(valueLines.size),
  };
}

export type AddCombinationBlocker =
  | "no_options"
  | "missing_values"
  | "invalid_values"
  | "limit";

function addBlocker(
  optionNames: ProductVariantOptionName[],
  optionValues: Record<ProductVariantOptionName, string[]>,
  count: number
): AddCombinationBlocker | null {
  if (optionNames.length === 0) {
    return "no_options";
  }
  if (optionNames.some((name) => optionValues[name].length === 0)) {
    return "missing_values";
  }
  if (optionNames.some((name) => hasInvalidOptionValue(optionValues[name]))) {
    return "invalid_values";
  }
  return count < MAX_VARIANTS ? null : "limit";
}

export type SaveBlocker =
  | "no_options"
  | "default_sku"
  | "invalid_values"
  | "no_combinations"
  | "not_unique"
  | "too_many"
  | "incomplete";

export function validateVariantDrafts(
  optionNames: ProductVariantOptionName[],
  optionValues: Record<ProductVariantOptionName, string[]>,
  variants: VariantDraft[],
  defaultVariantHasSku = false
) {
  const invalidOptions = optionNames.filter(
    (name) =>
      optionValues[name].length === 0 ||
      hasInvalidOptionValue(optionValues[name])
  );
  const optionsAreReady = optionNames.length > 0 && invalidOptions.length === 0;
  const blocker = addBlocker(optionNames, optionValues, variants.length);
  const completeVariants = variants.every((variant) => {
    const keys = Object.keys(variant.values).filter((name) =>
      optionNames.includes(name as ProductVariantOptionName)
    );
    return (
      keys.length === optionNames.length &&
      optionNames.every((name) => {
        const value = variant.values[name];
        return typeof value === "string" && optionValues[name].includes(value);
      })
    );
  });
  // a row still missing a value repeats nothing: only rows with every value chosen are compared
  const combinationKeys = variants.flatMap((variant) => {
    const key = combinationKey(optionNames, variant.values);
    return key === null ? [] : [key];
  });
  const combinationsAreUnique =
    new Set(combinationKeys).size === combinationKeys.length;

  const canSubmit =
    optionNames.length > 0 &&
    invalidOptions.length === 0 &&
    variants.length > 0 &&
    variants.length <= MAX_VARIANTS &&
    completeVariants &&
    combinationsAreUnique;
  let saveBlocker: SaveBlocker | null = null;
  if (optionNames.length === 0) {
    saveBlocker = "no_options";
  } else if (defaultVariantHasSku) {
    saveBlocker = "default_sku";
  } else if (invalidOptions.length > 0) {
    saveBlocker = "invalid_values";
  } else if (variants.length === 0) {
    saveBlocker = "no_combinations";
  } else if (!combinationsAreUnique) {
    saveBlocker = "not_unique";
  } else if (variants.length > MAX_VARIANTS) {
    saveBlocker = "too_many";
  } else if (!completeVariants) {
    saveBlocker = "incomplete";
  }

  return {
    addBlocker: blocker,
    canAdd: blocker === null,
    canGenerate: optionsAreReady,
    canSubmit,
    combinationsAreUnique,
    invalidOptions,
    saveBlocker,
    // the values over their length limit: the save stays off and says why, at those fields
    tooLongOptions: optionNames.filter((name) =>
      hasTooLongOptionValue(optionValues[name])
    ),
  };
}

function combinationKey(
  optionNames: ProductVariantOptionName[],
  values: VariantDraft["values"]
): string | null {
  const chosen = optionNames.map((name) =>
    (values[name] ?? "").trim().toLowerCase()
  );
  return chosen.every(Boolean) ? JSON.stringify(chosen) : null;
}

/**
 * Every combination of the typed values (the cartesian product, in the order of the options and of the lines) that the
 * list does not have yet: a row with the same values, in any case, is not repeated.
 */
function presentKeys(
  optionNames: ProductVariantOptionName[],
  variants: VariantDraft[]
): Set<string> {
  return new Set(
    variants.flatMap((variant) => {
      const key = combinationKey(optionNames, variant.values);
      return key === null ? [] : [key];
    })
  );
}

/**
 * How many combinations "Adicionar todas" would add, counted without listing them: the values can be pasted by the
 * hundred, and the product of three options of 100 lines is a million rows.
 */
export function missingCombinationCount(
  optionNames: ProductVariantOptionName[],
  optionValues: Record<ProductVariantOptionName, string[]>,
  variants: VariantDraft[]
): number {
  if (optionNames.length === 0) {
    return 0;
  }
  const typed = optionNames.map(
    (name) => new Set(optionValues[name].map((value) => value.toLowerCase()))
  );
  const total = typed.reduce((product, values) => product * values.size, 1);
  let alreadyListed = 0;
  for (const key of presentKeys(optionNames, variants)) {
    const chosen: string[] = JSON.parse(key);
    if (chosen.every((value, index) => typed[index]?.has(value))) {
      alreadyListed += 1;
    }
  }
  return total - alreadyListed;
}

export function missingCombinations(
  optionNames: ProductVariantOptionName[],
  optionValues: Record<ProductVariantOptionName, string[]>,
  variants: VariantDraft[]
): VariantDraft[] {
  if (optionNames.length === 0) {
    return [];
  }
  let combinations: VariantDraft["values"][] = [{}];
  for (const name of optionNames) {
    combinations = combinations.flatMap((values) =>
      optionValues[name].map((value) => ({ ...values, [name]: value }))
    );
  }
  const present = presentKeys(optionNames, variants);
  return combinations
    .filter((values) => !present.has(combinationKey(optionNames, values) ?? ""))
    .map((values) => ({ values }));
}

export interface CombinationCap {
  max: number;
  source: "plan" | "product";
}

/** The configuration replaces the default variant, which the plan's usage already counts. */
const REPLACED_DEFAULT_VARIANT = 1;

export function combinationCap(planRoom: number | null): CombinationCap {
  if (
    planRoom === null ||
    planRoom + REPLACED_DEFAULT_VARIANT >= MAX_VARIANTS
  ) {
    return { max: MAX_VARIANTS, source: "product" };
  }
  return { max: planRoom + REPLACED_DEFAULT_VARIANT, source: "plan" };
}

export type AllCombinationsResult =
  | { kind: "added"; variants: VariantDraft[] }
  | { kind: "nothing_new" }
  | { cap: CombinationCap; kind: "over_cap"; total: number };

export function addAllCombinations(
  optionNames: ProductVariantOptionName[],
  optionValues: Record<ProductVariantOptionName, string[]>,
  variants: VariantDraft[],
  cap: CombinationCap
): AllCombinationsResult {
  const missing = missingCombinationCount(optionNames, optionValues, variants);
  if (missing === 0) {
    return { kind: "nothing_new" };
  }
  const total = variants.length + missing;
  if (total > cap.max) {
    return { cap, kind: "over_cap", total };
  }
  return {
    kind: "added",
    variants: [
      ...variants,
      ...missingCombinations(optionNames, optionValues, variants),
    ],
  };
}

export const ALL_COMBINATIONS_PRESENT =
  "Todas as combinações já estão na lista.";

export const ADD_NEEDS_VALUES =
  "Preencha os valores de cada opção para adicionar combinações.";

const ADD_FIX_VALUES =
  "Corrija os valores das opções para adicionar combinações.";

export const ADD_AT_LIMIT = `O limite é de ${MAX_VARIANTS} combinações por produto.`;

const ADD_REASONS: Record<
  Exclude<AddCombinationBlocker, "no_options">,
  string
> = {
  invalid_values: ADD_FIX_VALUES,
  limit: ADD_AT_LIMIT,
  missing_values: ADD_NEEDS_VALUES,
};

/** The sentence under the button; `null` when nothing is blocked or when no option is checked, which the sentence at the top of the form already says. */
export function addCombinationReason(
  blocker: AddCombinationBlocker | null
): string | null {
  return blocker === null || blocker === "no_options"
    ? null
    : ADD_REASONS[blocker];
}

export function overCapMessage(total: number, cap: CombinationCap): string {
  const limit =
    cap.source === "product"
      ? `o limite é ${formatQuantity(cap.max)} por produto`
      : `seu plano deixa este produto com até ${formatQuantity(cap.max)}`;
  return `Seriam ${formatQuantity(total)} combinações e ${limit}. Nenhuma foi adicionada.`;
}

export const SAVE_NEEDS_VALUES = "Escolha um valor em cada combinação.";

/**
 * Why the configuration waits for what was typed in the default variant and not saved, which goes away with it; `null`
 * when nothing was. A saved SKU already refuses the configuration, so the typed one is erased, not saved.
 */
export function typedDefaultReason(typed: {
  price: boolean;
  sku: boolean;
}): string | null {
  let ask: string;
  if (typed.price && typed.sku) {
    ask = "Salve o preço e apague o SKU digitado";
  } else if (typed.price) {
    ask = "Salve o preço digitado";
  } else if (typed.sku) {
    ask = "Apague o SKU digitado";
  } else {
    return null;
  }
  return `${ask} antes de salvar as variantes: a configuração substitui a variante padrão.`;
}

export function addAllCombinationsLabel(missing: number): string {
  return missing > 0
    ? `Adicionar todas as combinações (${formatQuantity(missing)})`
    : "Adicionar todas as combinações";
}

/** The plan's active-variant limit refused the configuration (L1 of the corte 1.6): the limit, never "the product changed". */
export const VARIANT_LIMIT_REACHED =
  "Seu plano chegou ao limite de variantes. Nada foi alterado.";

const STOCK_HISTORY_REFUSED =
  "Este produto já teve estoque, por isso não aceita variantes. Cadastre outro sem preencher “Quantos você tem agora” e crie as variantes nele. Depois zere o estoque deste e arquive.";

/** A `CONFLICT` that reading the product again or trying again does not change. */
export function isStockHistoryRefusal(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "CONFLICT" &&
    rpcErrorReason(error) === "product_default_variant_stock_history_conflict"
  );
}

/**
 * A direct write the answer of which never came (no answer) or came as a 5xx: it may have been saved, so the screen
 * reads the variants again before anyone sends it a second time.
 */
export function isVariantWriteInDoubt(error: unknown): boolean {
  return isDirectWriteInDoubt(error);
}

export function variantErrorMessage(error: unknown, subject?: string): string {
  const head = commonOrInDoubtMessage(error, subject);
  if (head !== undefined) {
    return head;
  }
  const code = rpcErrorCode(error);
  if (code === "UNAUTHORIZED") {
    return subject === undefined
      ? "Não foi possível salvar as variantes."
      : "Não foi possível carregar as variantes.";
  }
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (code === "BAD_REQUEST") {
    return "Revise os valores e as combinações informadas.";
  }
  if (code === "NOT_FOUND") {
    return "O produto não existe mais nesta loja.";
  }
  if (isLimitReached(error)) {
    return VARIANT_LIMIT_REACHED;
  }
  if (isStockHistoryRefusal(error)) {
    return STOCK_HISTORY_REFUSED;
  }
  if (code === "CONFLICT") {
    return "O produto mudou ou as variantes já foram configuradas. Confira as variantes e tente novamente.";
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return CATALOG_UNAVAILABLE_TEXT;
  }
  return subject === undefined
    ? "Não foi possível salvar as variantes. Tente novamente."
    : "Não foi possível carregar as variantes. Tente novamente.";
}

/** The server's reason for a SKU that another variant of the organization already has (`duplicate_sku`). */
export function isDuplicateSkuError(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "CONFLICT" &&
    rpcErrorReason(error) === "duplicate_sku"
  );
}

/** Said at the field that was typed, naming the SKU (U-14): never mixed with "the product changed". */
export function duplicateSkuMessage(sku: string): string {
  return `O SKU ${sku.trim()} já está em uso por outra variante. Use outro código.`;
}

/** The button of the warning names the SKU it erases, so nobody clears a code without seeing which. */
export function clearDefaultSkuLabel(sku: string): string {
  return `Limpar SKU "${sku}" da variante padrão`;
}

/** Said after the button: the code that is gone (the field of the variant is empty and has the focus). */
export function clearedDefaultSkuNotice(sku: string): string {
  return `SKU "${sku}" apagado da variante padrão.`;
}

export const VARIANTS_CHANGED_TEXT =
  "O produto mudou. Atualize as variantes antes de tentar novamente.";

export function variantSkuErrorMessage(error: unknown): string {
  if (rpcErrorCode(error) === "CONFLICT") {
    return VARIANTS_CHANGED_TEXT;
  }
  return variantErrorMessage(error);
}
