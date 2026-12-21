/** The submit button while a form's save is in flight; one phrase for every form. */
export const SAVING_TEXT = "Salvando…";

/** The submit button of a form that edits something that already exists. */
export const SAVE_CHANGES_TEXT = "Salvar alterações";

/** The text of a form's submit button: in flight first, then the edit of something existing, else the create text. */
export function submitText(
  saving: boolean,
  editing: boolean,
  createText: string
): string {
  if (saving) {
    return SAVING_TEXT;
  }
  return editing ? SAVE_CHANGES_TEXT : createText;
}
