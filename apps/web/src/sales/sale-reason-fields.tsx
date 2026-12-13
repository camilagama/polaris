import { type ChangeEvent, useCallback } from "react";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/ui/field";
import { InputGroup, InputGroupTextarea } from "@/ui/input-group";
import { OptionalMark } from "@/ui/optional-mark";
import { NO_REASON_TEXT } from "../lib/reason-text";
import { FieldTexts, SelectField } from "./sale-fields";

/* The optional reason of a cancellation or of a return, on the components of src/ui (ADR 0103): the reason in a
   Select (with the no-reason text as a choice, so it can be chosen back) and the note under it, with its
   counter. The review of the dialog takes the place of these fields, so they are never shown turned off. */

/** The Select's value for "no reason" (the draft keeps ""). */
const NO_REASON = "none";

interface ReasonFieldsProps {
  errors: { note?: string | undefined; reason?: string | undefined };
  legend: string;
  noteCounter: string;
  onNoteChange: (value: string) => void;
  onReasonChange: (code: string) => void;
  /** The ids of the controls: `${prefix}-reason` and `${prefix}-note`. */
  prefix: string;
  reasonCode: string;
  reasonNote: string;
  reasons: readonly (readonly [string, string])[];
}

export function ReasonFields({
  errors,
  legend,
  noteCounter,
  onNoteChange,
  onReasonChange,
  prefix,
  reasonCode,
  reasonNote,
  reasons,
}: ReasonFieldsProps) {
  const handleReason = useCallback(
    (value: string) => onReasonChange(value === NO_REASON ? "" : value),
    [onReasonChange]
  );
  const handleNote = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) =>
      onNoteChange(event.target.value),
    [onNoteChange]
  );
  const noteId = `${prefix}-note`;
  const required = reasonCode === "other";
  const requiredId = `${noteId}-required`;
  const describedIds = [
    errors.note ? `${noteId}-error` : null,
    required ? requiredId : null,
    `${noteId}-hint`,
  ].filter((id): id is string => id !== null);
  return (
    <FieldSet className="gap-3">
      {/* the group's name for the screen reader; on screen the label of the list says it */}
      <FieldLegend className="sr-only">{legend}</FieldLegend>
      <SelectField
        error={errors.reason}
        id={`${prefix}-reason`}
        label="Motivo"
        onChange={handleReason}
        optional
        options={[
          { id: NO_REASON, label: NO_REASON_TEXT },
          ...reasons.map(([code, label]) => ({ id: code, label })),
        ]}
        placeholder={NO_REASON_TEXT}
        value={reasonCode === "" ? NO_REASON : reasonCode}
      />
      {reasonCode === "" ? null : (
        <Field className="min-w-0" data-invalid={Boolean(errors.note)}>
          <FieldLabel htmlFor={noteId}>
            Observação {required ? null : <OptionalMark />}
          </FieldLabel>
          <InputGroup className="h-auto touch:h-auto items-stretch">
            <InputGroupTextarea
              aria-describedby={describedIds.join(" ")}
              aria-invalid={errors.note ? true : undefined}
              id={noteId}
              onChange={handleNote}
              rows={3}
              value={reasonNote}
            />
          </InputGroup>
          {required ? (
            <FieldDescription id={requiredId}>
              Obrigatória para Outro.
            </FieldDescription>
          ) : null}
          <FieldTexts error={errors.note} hint={noteCounter} id={noteId} />
        </Field>
      )}
    </FieldSet>
  );
}
