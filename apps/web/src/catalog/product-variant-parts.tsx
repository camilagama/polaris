import type { FormEvent, ReactNode } from "react";
import { Button } from "@/ui/button";
import { FieldError } from "@/ui/field";
import { ResultAlert } from "@/ui/result-notice";
import { SUPPORT_CLASS } from "@/ui/title-class";

/* The two sections of the variants panel that save one value per variant (the SKU and the list price) draw the
   same three things: a block with a title and a sentence, a form of one field per variant with the one button
   that saves the section, and the line that says how the save went. */

interface VariantSectionProps {
  children: ReactNode;
  /** One sentence. */
  help: string;
  id: string;
  title: string;
}

export function VariantSection({
  children,
  help,
  id,
  title,
}: VariantSectionProps) {
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="grid gap-3 border-border border-t px-(--card-spacing) pt-4"
    >
      <div className="grid gap-0.5">
        <h3 className="text-section" id={`${id}-title`}>
          {title}
        </h3>
        <p className={SUPPORT_CLASS}>{help}</p>
      </div>
      {children}
    </section>
  );
}

interface VariantSaveFormProps {
  /** A value cannot be saved as it is: the button stays reachable, off, and reads the message of that field. */
  blockedBy?: string | undefined;
  buttonLabel: string;
  children: ReactNode;
  disabled: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/**
 * The variants of a section (the fields, one per variant) and the one button that saves what changed in them, at the
 * end of the list: one "Salvar" per section, not one per row. Enter in a field sends the same.
 */
export function VariantSaveForm({
  blockedBy,
  buttonLabel,
  children,
  disabled,
  onSubmit,
}: VariantSaveFormProps) {
  return (
    <form className="grid gap-3" noValidate onSubmit={onSubmit}>
      {children}
      <div className="flex justify-end">
        <Button
          aria-describedby={blockedBy}
          aria-disabled={blockedBy === undefined ? undefined : true}
          disabled={disabled}
          size="sm"
          type="submit"
          variant="outline"
        >
          {buttonLabel}
        </Button>
      </div>
    </form>
  );
}

interface VariantFieldRowProps {
  children: ReactNode;
  /** The message of the field and the id its `aria-describedby` points to, under the field. */
  error?:
    | { id: string; live?: "assertive" | "polite" | undefined; text: string }
    | undefined;
}

/** One variant: the field (with its label) and, under it, what is wrong with it. */
export function VariantFieldRow({ children, error }: VariantFieldRowProps) {
  return (
    <div className="grid gap-1">
      {children}
      {error ? (
        <FieldError id={error.id} live={error.live}>
          {error.text}
        </FieldError>
      ) : null}
    </div>
  );
}

/** How a save went: `saved` is a status, `error` an alert, `conflict` an alert with the way out. */
export interface VariantSaveOutcome {
  kind: "conflict" | "error" | "saved";
  text: string;
}

interface VariantSaveNoticeProps {
  onReload: () => void;
  outcome: VariantSaveOutcome | null;
}

/** How the save went: a conflict is an error with the way out (read the variants again); any other error is an
    alert with text and icon; success is a status. */
export function VariantSaveNotice({
  onReload,
  outcome,
}: VariantSaveNoticeProps) {
  if (!outcome) {
    return null;
  }
  if (outcome.kind === "conflict") {
    return (
      <ResultAlert
        stacked={
          <Button onClick={onReload} size="sm" type="button" variant="outline">
            Atualizar variantes
          </Button>
        }
        tone="error"
      >
        {outcome.text}
      </ResultAlert>
    );
  }
  if (outcome.kind === "error") {
    return <FieldError>{outcome.text}</FieldError>;
  }
  return (
    <p className={SUPPORT_CLASS} role="status">
      {outcome.text}
    </p>
  );
}
