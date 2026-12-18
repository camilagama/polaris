/** The name of the one variant every product starts with. Labels write it and `itemLabel` compares against it, so both sides must read this constant: a drifted copy would stop matching with no type error. */
export const DEFAULT_VARIANT_TEXT = "Variante padrão";

/** The short label of a variant: its option values joined ("Azul / M"), or the default variant's name when it has none. */
export function variantValuesText(variant: {
  values: ReadonlyArray<{ optionValueName: string }>;
}): string {
  const values = variant.values.map((value) => value.optionValueName);
  return values.length > 0 ? values.join(" / ") : DEFAULT_VARIANT_TEXT;
}
