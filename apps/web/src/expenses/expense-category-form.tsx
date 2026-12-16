import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { MAX_EXPENSE_CATEGORY_NAME_LENGTH } from "@polaris/domain/expenses/expense";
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
import {
  ConnectionRequiredDialogNotice,
  connectionControlProps,
  connectionDialogReasonId,
} from "../app-shell/connection-required-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { SAVE_CHANGES_TEXT, SAVING_TEXT } from "../lib/save-text";
import { isDraftChanged, useHoldSwap } from "../lib/unsent-work";
import { SelectField } from "../sales/sale-fields";
import { ExpenseTextField } from "./expense-fields";
import { EXPENSE_GROUP_ORDER, type ExpenseGroupKey } from "./expense-model";
import { useFeedbackFocus } from "./feedback-focus";
import type { Feedback } from "./use-command-runner";
import { ResultAlert } from "@/ui/result-notice";

export interface CategoryDraft {
  group: ExpenseGroupKey;
  name: string;
}

interface ExpenseCategoryFormProps {
  /** A command is running: the fields and buttons are off and the submit button says so. */
  saving: boolean;
  /** The category being renamed; null creates one. */
  editing: ExpenseCategoryReadModel | null;
  /** What the last command said while the form is open: the dialog covers the top of the screen. */
  feedback: Feedback | null;
  /** What was typed and kept when the form was closed by Esc or "Fechar", for the same category or a new one. */
  keptDraft?: CategoryDraft | undefined;
  onCancel: () => void;
  /** Every change of the draft, so the panel can keep it when the form closes; `null` while it is as it started. */
  onDraftChange: (draft: CategoryDraft | null) => void;
  /** Resolves when the command is over; the panel closes the dialog when it went through. */
  onSave: (draft: CategoryDraft) => Promise<void>;
}

const GROUP_OPTIONS = EXPENSE_GROUP_ORDER.map((item) => ({
  id: item.key,
  label: item.label,
}));

const NAME_FIELD_ID = "expense-category-name";

function submitLabel(saving: boolean, editing: boolean): string {
  if (saving) {
    return SAVING_TEXT;
  }
  return editing ? SAVE_CHANGES_TEXT : "Adicionar categoria";
}

function draftFrom(editing: ExpenseCategoryReadModel | null): CategoryDraft {
  return editing
    ? { group: editing.groupKey, name: editing.name }
    : { group: "operational", name: "" };
}

/**
 * The content of the category dialog (the whole screen on a phone): a new category with its group and name, or a new
 * name for the one given (the group of a category does not change).
 */
export function ExpenseCategoryForm({
  editing,
  feedback,
  keptDraft,
  onCancel,
  onDraftChange,
  onSave,
  saving,
}: ExpenseCategoryFormProps) {
  const [draft, setDraft] = useState<CategoryDraft>(
    () => keptDraft ?? draftFrom(editing)
  );
  const [initialDraft] = useState<CategoryDraft>(() => draftFrom(editing));
  const [error, setError] = useState<string | null>(null);
  const changed = isDraftChanged(draft, initialDraft);
  useEffect(
    () => onDraftChange(changed ? draft : null),
    [changed, draft, onDraftChange]
  );
  useHoldSwap(changed);
  const noticeRef = useFeedbackFocus(feedback);
  const online = useConnectionOnline();

  const handleGroup = useCallback((value: string) => {
    const match = EXPENSE_GROUP_ORDER.find((item) => item.key === value);
    if (match) {
      setDraft((current) => ({ ...current, group: match.key }));
    }
  }, []);
  const handleName = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const name = event.currentTarget.value;
    setDraft((current) => ({ ...current, name }));
    setError(null);
  }, []);
  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (draft.name.trim() === "") {
        setError("Informe o nome da categoria.");
        focusLater(() => document.getElementById(NAME_FIELD_ID)?.focus());
        return;
      }
      if (editing && draft.name.trim() === editing.name) {
        onCancel();
        return;
      }
      await onSave(draft);
    },
    [draft, editing, onCancel, onSave]
  );

  return (
    <DialogForm onSubmit={handleSubmit}>
      <DialogHeader>
        <DialogTitle>
          {editing ? "Renomear categoria" : "Nova categoria"}
        </DialogTitle>
      </DialogHeader>
      <DialogBody>
        {feedback ? (
          <ResultAlert ref={noticeRef} tone={feedback.kind}>
            {feedback.text}
          </ResultAlert>
        ) : null}
        {editing ? null : (
          <SelectField
            disabled={saving}
            id="expense-new-category-group"
            label="Grupo"
            onChange={handleGroup}
            options={GROUP_OPTIONS}
            placeholder="Escolha o grupo"
            value={draft.group}
          />
        )}
        <ExpenseTextField
          disabled={saving}
          error={error ?? undefined}
          id={NAME_FIELD_ID}
          label="Nome da categoria"
          maxLength={MAX_EXPENSE_CATEGORY_NAME_LENGTH}
          onChange={handleName}
          value={draft.name}
        />
      </DialogBody>
      <ConnectionRequiredDialogNotice online={online} />
      <DialogFooter>
        <Button
          disabled={saving}
          onClick={onCancel}
          size="xl"
          type="button"
          variant="outline"
        >
          Cancelar
        </Button>
        <Button
          {...connectionControlProps(online, connectionDialogReasonId)}
          disabled={saving}
          size="xl"
          type="submit"
        >
          {submitLabel(saving, editing !== null)}
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}
