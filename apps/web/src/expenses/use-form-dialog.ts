import { useCallback, useRef, useState } from "react";

interface Versioned {
  id: string;
  /** Absent for an item that has no version: the form then starts over only when another item opens. */
  version?: number | undefined;
}

type DraftSlot = "copy" | "edit" | "new";

/** The form is closed (null), creating one, or editing one. */
type FormTarget<T> = T | "new" | null;

interface KeptEntry<D> {
  draft: D;
  key: string;
}

interface FormDialogOptions<T> {
  /** The command running in this part of the screen: while one runs, Esc and "Fechar" do not close the form. */
  busy: boolean;
  /** Called when a form opens: the message of the last command belongs to the screen it covers. */
  onOpen: () => void;
  /** What opened the form, for the focus to go back to when it closes; a stable function. */
  originOf: (next: T | "new") => () => HTMLElement | null;
}

/** What opened the form (or, when its row left the list, the button of a new one): "Nova categoria" or the "…" menu of the category. */
export function categoryFormOrigin<T extends { id: string }>(
  next: T | "new"
): () => HTMLElement | null {
  return next === "new"
    ? () => document.querySelector<HTMLElement>("[data-category-new]")
    : () =>
        document.querySelector<HTMLElement>(
          `[data-category-id="${next.id}"] [data-category-menu]`
        ) ?? document.querySelector<HTMLElement>("[data-category-new]");
}

/**
 * The form of a part of a screen (Despesas, Categorias) as a dialog (the whole screen on a phone): which form it holds,
 * which key starts it over, where the focus goes back to, and the draft kept between openings.
 * `target` stays until the dialog has closed, so it does not turn into another form while it fades. What was typed
 * when the form was closed by Esc or "Fechar" comes back at the next opening of the same form (in memory only);
 * "Cancelar" and a saved form throw it away (`close`). The blank new one, an item being edited and a new one started
 * from an item (`openCopy`) each keep their draft apart, so none replaces or throws away what was typed in another.
 */
export function useFormDialog<T extends Versioned, D>({
  busy,
  onOpen,
  originOf,
}: FormDialogOptions<T>) {
  const [target, setTarget] = useState<FormTarget<T>>(null);
  const [open, setOpen] = useState(false);
  const [formCount, setFormCount] = useState(0);
  const [source, setSource] = useState<T | null>(null);
  const originRef = useRef<() => HTMLElement | null>(() => null);
  const drafts = useRef<Record<DraftSlot, KeptEntry<D> | null>>({
    copy: null,
    edit: null,
    new: null,
  });
  const draftSlot = useRef<DraftSlot>("new");
  const draftKey = useRef("");
  const [hasDraft, setHasDraft] = useState(false);

  const keep = useCallback((entry: KeptEntry<D> | null) => {
    drafts.current[draftSlot.current] = entry;
    setHasDraft(Object.values(drafts.current).some(Boolean));
  }, []);
  const onDraftChange = useCallback(
    (draft: D | null) => {
      keep(draft && { draft, key: draftKey.current });
    },
    [keep]
  );
  /** True while what is kept for an edit is what was typed on this item. */
  const keepsEdit = useCallback(
    (id: string) => drafts.current.edit?.key === id,
    []
  );
  /** "Cancelar", a saved form: the form closes and what was typed is thrown away. */
  const close = useCallback(() => {
    keep(null);
    setOpen(false);
  }, [keep]);
  const openForm = useCallback(
    (next: T | "new", pressed?: HTMLElement | null) => {
      onOpen();
      const fallback = originOf(next);
      originRef.current = () => (pressed?.isConnected ? pressed : fallback());
      setSource(null);
      setTarget(next);
      setOpen(true);
    },
    [onOpen, originOf]
  );
  const openCopy = useCallback(
    (from: T, pressed: HTMLElement | null) => {
      openForm("new", pressed);
      setSource(from);
    },
    [openForm]
  );
  const finalFocus = useCallback(() => originRef.current() ?? true, []);
  /** Esc and "Fechar": the form closes and the draft stays. */
  const onOpenChange = useCallback(
    (next: boolean) => {
      if (!(next || busy)) {
        setOpen(false);
      }
    },
    [busy]
  );
  /** The form is gone: the next one starts from nothing. */
  const onOpenChangeComplete = useCallback((next: boolean) => {
    if (!next) {
      setTarget(null);
      setFormCount((count) => count + 1);
    }
  }, []);

  // the kept draft is the one of the same item (or of a new one): another item starts from its own data
  const copyOf = target === "new" ? source : null;
  let formKey = "closed";
  let keptKey = "";
  let slot: DraftSlot = "new";
  if (copyOf !== null) {
    keptKey = `${copyOf.id}:${copyOf.version ?? 0}`;
    formKey = `copy:${keptKey}:${formCount}`;
    slot = "copy";
  } else if (target === "new") {
    formKey = `new:${formCount}`;
    keptKey = "new";
  } else if (target !== null) {
    formKey = `${target.id}:${target.version ?? 0}`;
    keptKey = target.id;
    slot = "edit";
  }
  draftSlot.current = slot;
  draftKey.current = keptKey;
  const kept = drafts.current[slot];
  const keptDraft = kept?.key === keptKey ? kept.draft : undefined;

  return {
    close,
    copyOf,
    /** The props of the `Dialog` root. */
    dialog: { onOpenChange, onOpenChangeComplete, open },
    editing: target === "new" ? null : target,
    finalFocus,
    formKey,
    /** Some form of this part keeps something typed, open or closed. */
    hasDraft,
    keepsEdit,
    keptDraft,
    onDraftChange,
    open,
    openCopy,
    openForm,
  };
}
