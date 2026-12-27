import {
  createContext,
  type Dispatch,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  changedIds,
  type FieldDrafts,
  withoutDraft,
} from "./product-variant-drafts";
import type { VariantConfigurationDraft } from "./product-variants-model";

export type VariantFieldName = "price" | "sku";

export type KeptFields = Partial<Record<VariantFieldName, FieldDrafts>>;

/**
 * What was typed in the variants of one product and not sent. The page keeps it because the dialog's popup, and the
 * sections with it, leave the page on Esc, ×, "Fechar" and the step back.
 */
export interface KeptVariants {
  configuration: VariantConfigurationDraft | null;
  fields: KeptFields;
  productId: string;
}

function entryOf(
  current: KeptVariants | null,
  productId: string
): KeptVariants {
  return current?.productId === productId
    ? current
    : { configuration: null, fields: {}, productId };
}

function unlessEmpty(entry: KeptVariants): KeptVariants | null {
  return entry.configuration === null && Object.keys(entry.fields).length === 0
    ? null
    : entry;
}

/** `current` itself when nothing changes, so a report of what is already kept draws nothing again. */
export function keptWithConfiguration(
  current: KeptVariants | null,
  productId: string,
  configuration: VariantConfigurationDraft | null
): KeptVariants | null {
  const entry = entryOf(current, productId);
  return entry.configuration === configuration
    ? current
    : unlessEmpty({ ...entry, configuration });
}

export function keptWithFields(
  current: KeptVariants | null,
  productId: string,
  name: VariantFieldName,
  drafts: FieldDrafts
): KeptVariants | null {
  const entry = entryOf(current, productId);
  if (JSON.stringify(entry.fields[name] ?? {}) === JSON.stringify(drafts)) {
    return current;
  }
  const { [name]: _replaced, ...others } = entry.fields;
  return unlessEmpty({
    ...entry,
    fields:
      Object.keys(drafts).length === 0 ? others : { ...others, [name]: drafts },
  });
}

/**
 * A value sent leaves what is kept, also when its answer arrives with the dialog closed. A text typed over it while
 * the answer was on its way stays.
 */
export function keptWithoutField(
  current: KeptVariants | null,
  productId: string,
  name: VariantFieldName,
  variantId: string,
  sent: string
): KeptVariants | null {
  const drafts = current?.productId === productId && current.fields[name];
  return drafts && drafts[variantId]?.text === sent
    ? keptWithFields(current, productId, name, withoutDraft(drafts, variantId))
    : current;
}

export interface FieldKeeper {
  /** What is kept for the product the dialog shows. */
  fields: KeptFields;
  forget: (
    productId: string,
    name: VariantFieldName,
    variantId: string,
    sent: string
  ) => void;
  keep: (
    productId: string,
    name: VariantFieldName,
    drafts: FieldDrafts
  ) => void;
}

const KeptFieldsContext = createContext<FieldKeeper | null>(null);
export const KeptFieldsScope = KeptFieldsContext.Provider;

const NOTHING_KEPT: KeptFields = {};

export function useKeptFields(): KeptFields {
  return useContext(KeptFieldsContext)?.fields ?? NOTHING_KEPT;
}

/** Whether the product the dialog shows has a SKU or a price typed and kept. */
export function useHasKeptFields(): boolean {
  return Object.keys(useKeptFields()).length > 0;
}

/**
 * The drafts of a section that saves one value per variant: they start from what the page kept, and what differs from
 * the saved values goes back to it. `forget` is for the value just sent.
 */
export function useKeptFieldDrafts(
  productId: string,
  name: VariantFieldName,
  rows: readonly { id: string; saved: string }[]
): [
  FieldDrafts,
  Dispatch<SetStateAction<FieldDrafts>>,
  (variantId: string, sent: string) => void,
] {
  const keeper = useContext(KeptFieldsContext);
  const [drafts, setDrafts] = useState<FieldDrafts>(
    () => keeper?.fields[name] ?? {}
  );
  // a text: the effect runs when what is unsent changes, not at each drawing, so "Cancelar" is not written over
  const unsent = JSON.stringify(
    Object.fromEntries(changedIds(drafts, rows).map((id) => [id, drafts[id]]))
  );
  const keep = keeper?.keep;
  useEffect(() => {
    const changed: FieldDrafts = JSON.parse(unsent);
    keep?.(productId, name, changed);
  }, [keep, name, productId, unsent]);
  const forgetKept = keeper?.forget;
  const forget = useCallback(
    (variantId: string, sent: string) =>
      forgetKept?.(productId, name, variantId, sent),
    [forgetKept, name, productId]
  );
  return [drafts, setDrafts, forget];
}
