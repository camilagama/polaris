import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import { type ChangeEvent, type ComponentProps, useCallback } from "react";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Field, FieldLabel } from "@/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/ui/input-group";
import { RetryButton } from "@/ui/retry-button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/ui/select";
import { Skeleton } from "@/ui/skeleton";
import { describedBy, FieldTexts } from "../sales/sale-fields";
import { groupCategories } from "./expense-model";

/* The fields and notices of the expenses screen on the components of src/ui (ADR 0103): label, control, help and
   error, with the ids of the error ("{id}-error") and of the help ("{id}-hint") in aria-describedby. */

interface ExpenseTextFieldProps {
  /** Text before the control, as the "R$" of an amount. */
  addon?: string | undefined;
  className?: string | undefined;
  disabled?: boolean | undefined;
  error?: string | undefined;
  hint?: string | undefined;
  id: string;
  inputMode?: ComponentProps<"input">["inputMode"];
  label: string;
  maxLength?: number | undefined;
  /** The draft field the change writes (the form reads it from the event). */
  name?: string | undefined;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  /** "Opcional" beside the label, in the same words on every form. */
  optional?: boolean | undefined;
  placeholder?: string | undefined;
  value: string;
}

export function ExpenseTextField({
  addon,
  className,
  disabled,
  error,
  hint,
  id,
  inputMode,
  label,
  maxLength,
  name,
  onChange,
  optional,
  placeholder,
  value,
}: ExpenseTextFieldProps) {
  return (
    <Field className={cn("min-w-0", className)} data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>
        {label}
        {optional ? (
          <span className="font-normal text-muted-foreground">Opcional</span>
        ) : null}
      </FieldLabel>
      <InputGroup>
        {addon ? <InputGroupAddon>{addon}</InputGroupAddon> : null}
        <InputGroupInput
          aria-describedby={describedBy(id, error, hint)}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          disabled={disabled}
          id={id}
          inputMode={inputMode}
          maxLength={maxLength}
          name={name}
          onChange={onChange}
          placeholder={placeholder}
          value={value}
        />
      </InputGroup>
      <FieldTexts error={error} hint={hint} id={id} />
    </Field>
  );
}

function categoryLabel(category: ExpenseCategoryReadModel): string {
  return category.status === "archived"
    ? `${category.name} (arquivada)`
    : category.name;
}

interface ExpenseCategorySelectProps {
  categories: readonly ExpenseCategoryReadModel[];
  className?: string | undefined;
  disabled?: boolean | undefined;
  error?: string | undefined;
  id: string;
  label: string;
  onChange: (categoryId: string) => void;
  placeholder?: string | undefined;
  /** "" is no category. */
  value: string;
}

/** The categories under the name of their group (Base UI Select): it opens below the field, never over it. */
export function ExpenseCategorySelect({
  categories,
  className,
  disabled,
  error,
  id,
  label,
  onChange,
  placeholder,
  value,
}: ExpenseCategorySelectProps) {
  const handleChange = useCallback(
    (next: string | null) => onChange(next ?? ""),
    [onChange]
  );
  const items: { label: string; value: string | null }[] = categories.map(
    (category) => ({ label: categoryLabel(category), value: category.id })
  );
  const labelId = `${id}-label`;
  return (
    <Field className={cn("min-w-0", className)} data-invalid={Boolean(error)}>
      <FieldLabel id={labelId}>{label}</FieldLabel>
      <Select
        disabled={disabled}
        items={items}
        onValueChange={handleChange}
        value={value === "" ? null : value}
      >
        <SelectTrigger
          aria-describedby={describedBy(id, error, undefined)}
          aria-invalid={error ? true : undefined}
          aria-labelledby={labelId}
          className="w-full min-w-0"
          id={id}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {groupCategories(categories).map((section) => (
            <SelectGroup key={section.key}>
              <SelectLabel>{section.label}</SelectLabel>
              {section.items.map((category) => (
                <SelectItem key={category.id} value={category.id}>
                  {categoryLabel(category)}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      <FieldTexts error={error} hint={undefined} id={id} />
    </Field>
  );
}

interface LoadErrorProps {
  busy?: boolean | undefined;
  message: string;
  onRetry: () => void;
}

/** A read that failed: the reason and "Tentar novamente"; never an empty list. */
export function LoadError({ busy, message, onRetry }: LoadErrorProps) {
  return (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription className="grid justify-items-start gap-2">
        {withoutRetryAsk(message)}
        <RetryButton disabled={busy} onClick={onRetry} />
      </AlertDescription>
    </Alert>
  );
}

const LOADING_ROW_WIDTHS = ["w-2/3", "w-1/2", "w-1/3"];

/** The height of the loading box of a panel. */
const LIST_NOTE_MIN_HEIGHT_CLASS = "min-h-[5.25rem] md:min-h-[4.125rem]";

/**
 * A loading box or an empty list inside the card. Loading is said to the screen reader and drawn as three skeleton
 * lines; the box keeps the height the visible line had, so the list that arrives does not push the screen.
 */
export function ListNote({
  children,
  loading,
}: {
  children: string;
  loading?: boolean | undefined;
}) {
  if (loading) {
    return (
      <div
        aria-busy="true"
        className={`grid ${LIST_NOTE_MIN_HEIGHT_CLASS} content-center gap-2`}
        role="status"
      >
        <span className="sr-only">{children}</span>
        {LOADING_ROW_WIDTHS.map((width) => (
          <Skeleton
            aria-hidden="true"
            className={`h-3.5 ${width}`}
            key={width}
          />
        ))}
      </div>
    );
  }
  return (
    // two lines kept on a phone: the paused-rules note of the recurring rules wraps to this box, and the box is the height the loading skeleton holds
    <p className="min-h-[5.25rem] py-6 text-center text-muted-foreground text-support md:min-h-0">
      {children}
    </p>
  );
}
