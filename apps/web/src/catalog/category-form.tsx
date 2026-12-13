import type { CategoryReadModel } from "@polaris/contracts";
import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useState,
} from "react";
import { Button } from "@/ui/button";
import {
  DialogBody,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { ResultAlert } from "@/ui/result-notice";
import {
  ConnectionRequiredDialogNotice,
  connectionControlProps,
  connectionDialogReasonId,
} from "../app-shell/connection-required-notice";
import { ExpenseTextField } from "../expenses/expense-fields";
import { useConnectionOnline } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { SAVE_CHANGES_TEXT, SAVING_TEXT } from "../lib/save-text";
import { isDraftChanged, useHoldSwap } from "../lib/unsent-work";
import {
  categoryNameCountLabel,
  categoryNameIsTooLong,
} from "./categories-model";

export interface CategoryDraft {
  name: string;
}

interface CategoryFormProps {
  disabled: boolean;
  /** The category being renamed; null creates one. */
  editing: CategoryReadModel | null;
  /** What the last command said while the dialog is open: it covers the top of the screen. */
  feedback: string | null;
  /** What was typed and kept when the dialog was closed by Esc or "Fechar", for the same category or a new one. */
  keptDraft?: CategoryDraft | undefined;
  onCancel: () => void;
  /** Every change of the draft, so the page can keep it when the dialog closes; `null` while it is as it started. */
  onDraftChange: (draft: CategoryDraft | null) => void;
  /** Resolves when the command is over; the page closes the dialog when it went through. */
  onSave: (name: string) => Promise<void>;
  /** The create or rename command of this dialog is in flight: the submit button says so. */
  saving: boolean;
}

const NAME_REQUIRED = "Informe o nome da categoria.";

const NAME_FIELD_ID = "category-name";

function submitLabel(saving: boolean, editing: boolean): string {
  if (saving) {
    return SAVING_TEXT;
  }
  return editing ? SAVE_CHANGES_TEXT : "Adicionar categoria";
}

function draftFrom(editing: CategoryReadModel | null): CategoryDraft {
  return { name: editing?.name ?? "" };
}

/** The content of the category dialog (the whole screen on a phone): a new category, or a new name for the one given. */
export function CategoryForm({
  disabled,
  editing,
  feedback,
  keptDraft,
  onCancel,
  onDraftChange,
  onSave,
  saving,
}: CategoryFormProps) {
  const [draft, setDraft] = useState<CategoryDraft>(
    () => keptDraft ?? draftFrom(editing)
  );
  const [initialDraft] = useState<CategoryDraft>(() => draftFrom(editing));
  const [showRequired, setShowRequired] = useState(false);
  const changed = isDraftChanged(draft, initialDraft);
  useEffect(
    () => onDraftChange(changed ? draft : null),
    [changed, draft, onDraftChange]
  );
  useHoldSwap(changed);
  const online = useConnectionOnline();

  const tooLong = categoryNameIsTooLong(draft.name);
  const requiredError =
    showRequired && draft.name.trim() === "" ? NAME_REQUIRED : undefined;
  const error = tooLong ? categoryNameCountLabel(draft.name) : requiredError;

  // an error from the server comes back with the field enabled again: the focus returns to it, as it was disabled while
  // the command ran
  useEffect(() => {
    if (feedback) {
      focusLater(() => document.getElementById(NAME_FIELD_ID)?.focus());
    }
  }, [feedback]);

  const handleName = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const name = event.currentTarget.value;
    setDraft({ name });
    setShowRequired(false);
  }, []);
  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (draft.name.trim() === "") {
        setShowRequired(true);
        focusLater(() => document.getElementById(NAME_FIELD_ID)?.focus());
        return;
      }
      if (!tooLong) {
        await onSave(draft.name);
      }
    },
    [draft.name, onSave, tooLong]
  );

  return (
    <DialogForm onSubmit={handleSubmit}>
      <DialogHeader>
        <DialogTitle>
          {editing ? "Renomear categoria" : "Nova categoria"}
        </DialogTitle>
      </DialogHeader>
      <DialogBody>
        {feedback ? <ResultAlert tone="error">{feedback}</ResultAlert> : null}
        <ExpenseTextField
          disabled={disabled}
          error={error}
          hint={error ? undefined : categoryNameCountLabel(draft.name)}
          id={NAME_FIELD_ID}
          label="Nome da categoria"
          onChange={handleName}
          placeholder="Ex.: Acessórios"
          value={draft.name}
        />
      </DialogBody>
      <ConnectionRequiredDialogNotice online={online} />
      <DialogFooter>
        <Button
          disabled={disabled}
          onClick={onCancel}
          size="xl"
          type="button"
          variant="outline"
        >
          Cancelar
        </Button>
        <Button
          {...connectionControlProps(online, connectionDialogReasonId)}
          disabled={disabled || tooLong}
          size="xl"
          type="submit"
        >
          {submitLabel(saving, editing !== null)}
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}
