import type {
  CustomerDuplicateMatchReadModel,
  CustomerReadModel,
} from "@polaris/contracts";
import {
  MAX_CUSTOMER_EMAIL_LENGTH,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_CUSTOMER_NOTES_LENGTH,
  MAX_CUSTOMER_PHONE_LENGTH,
} from "@polaris/domain/customers/customer";
import {
  type ChangeEvent,
  type FormEvent,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { submitText } from "@/lib/save-text";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { FORM_NOTICE_CLASS } from "@/ui/dialog-layout";
import { FactLine } from "@/ui/fact-line";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/ui/field";
import { FieldGroup } from "@/ui/field-group";
import { InputGroup, InputGroupInput } from "@/ui/input-group";
import { ResultNotice } from "@/ui/result-notice";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { useGuardedDialog } from "@/ui/use-guarded-dialog";
import {
  ProductTextAreaField,
  ProductTextField,
} from "../catalog/product-fields";
import { focusLater } from "../lib/focus";
import { formatInstantDay, formatQuantity } from "../lib/format";
import { CONTACT_CLASS, EmailText } from "./contact-atom";
import type { CustomerDraft } from "./customer-draft";
import {
  type ContactError,
  formatCustomerPhone,
  NAME_REQUIRED_TEXT,
} from "./customers-model";

const NOTES_LIMIT_TEXT = `Limite de ${formatQuantity(MAX_CUSTOMER_NOTES_LENGTH)} caracteres; o que passar disso não entra.`;

interface ContactFieldProps {
  id: string;
  invalid: boolean;
  label: string;
  maxLength: number;
  onChange: (value: string) => void;
  type: "email" | "tel";
  value: string;
}

/** Phone or e-mail: a marked one reads the one message of the form (U-24), which is by the button. */
function ContactField({
  id,
  invalid,
  label,
  maxLength,
  onChange,
  type,
  value,
}: ContactFieldProps) {
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
    [onChange]
  );
  return (
    <Field className="min-w-0" data-invalid={invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          aria-describedby={invalid ? "customer-contact-error" : undefined}
          aria-invalid={invalid ? true : undefined}
          autoComplete="off"
          id={id}
          maxLength={maxLength}
          onChange={handleChange}
          type={type}
          value={value}
        />
      </InputGroup>
    </Field>
  );
}

interface ContactGroupProps {
  contactError: ContactError | null;
  email: string;
  onEmail: (value: string) => void;
  onPhone: (value: string) => void;
  phone: string;
}

/** One of the two is required, so neither says "Opcional": the legend says it once, over both. A malformed e-mail marks only the e-mail. */
export function ContactGroup({
  contactError,
  email,
  onEmail,
  onPhone,
  phone,
}: ContactGroupProps) {
  return (
    <FieldSet aria-describedby="customer-contact-help">
      <FieldLegend className="mb-3 text-pretty" variant="label">
        Telefone ou e-mail (um dos dois)
      </FieldLegend>
      <div className="grid gap-4 md:grid-cols-2">
        <ContactField
          id="customer-phone"
          invalid={contactError?.field === "both"}
          label="Telefone"
          maxLength={MAX_CUSTOMER_PHONE_LENGTH}
          onChange={onPhone}
          type="tel"
          value={phone}
        />
        <ContactField
          id="customer-email"
          invalid={contactError !== null}
          label="E-mail"
          maxLength={MAX_CUSTOMER_EMAIL_LENGTH}
          onChange={onEmail}
          type="email"
          value={email}
        />
      </div>
      <FieldDescription id="customer-contact-help">
        E-mail e telefone podem se repetir entre clientes.
      </FieldDescription>
    </FieldSet>
  );
}

/** `w-max` makes the whole contact the least width of the box around it; `max-w-full` still wraps a wider one. */
const CONTACT_ATOM_CLASS = cn(CONTACT_CLASS, "w-max");

interface CandidateProps {
  customer: CustomerReadModel;
  disabled: boolean;
  isCurrent: boolean;
  matchedBy: Array<"email" | "phone">;
  onUseExisting: (customer: CustomerReadModel) => void;
  usable: boolean;
}

/** What the two customers have in common, in the order the person reads it: "Mesmo e-mail e telefone". */
function matchLabel(matchedBy: Array<"email" | "phone">): string {
  const fields = [
    matchedBy.includes("email") ? "e-mail" : null,
    matchedBy.includes("phone") ? "telefone" : null,
  ].filter((field) => field !== null);
  return `Mesmo ${fields.join(" e ")}`;
}

function DuplicateCandidate({
  customer,
  disabled,
  isCurrent,
  matchedBy,
  onUseExisting,
  usable,
}: CandidateProps) {
  const handleUse = useCallback(
    () => onUseExisting(customer),
    [customer, onUseExisting]
  );
  const archived = customer.status === "archived";
  const contacts = [
    {
      content: customer.phone ? (
        <span className={CONTACT_ATOM_CLASS}>
          {formatCustomerPhone(customer.phone)}
        </span>
      ) : null,
      key: "phone",
    },
    {
      content: customer.email ? (
        <span className={CONTACT_ATOM_CLASS}>
          <EmailText email={customer.email} />
        </span>
      ) : null,
      key: "email",
    },
  ].filter((contact) => Boolean(contact.content));
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      {/* no `min-w-0`, and a flex column (a grid does not count the clipped line of contacts): the box is never narrower than its widest contact, so the button wraps under it instead */}
      <div className="flex max-w-full flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <strong className={NAME_CLASS}>{customer.name}</strong>
          {archived ? <Badge variant="secondary">Arquivado</Badge> : null}
        </div>
        <p
          className={cn(SUPPORT_CLASS, "overflow-hidden [&>span>span]:min-w-0")}
        >
          <FactLine facts={contacts} />
        </p>
        <p className={SUPPORT_CLASS}>{matchLabel(matchedBy)}</p>
        {archived && usable ? (
          <p className={SUPPORT_CLASS}>
            Selecionar este cadastro não o restaura.
          </p>
        ) : null}
        {archived && !usable && !isCurrent ? (
          <p className={SUPPORT_CLASS}>
            Arquivado não recebe venda. Para usar este cadastro, restaure-o em
            Clientes.
          </p>
        ) : null}
      </div>
      {usable ? (
        <Button
          aria-label={`Usar existente: ${customer.name}`}
          disabled={disabled}
          onClick={handleUse}
          type="button"
        >
          Usar existente
        </Button>
      ) : null}
    </li>
  );
}

interface DuplicatesProps {
  canUseExisting: ((customer: CustomerReadModel) => boolean) | undefined;
  currentCustomerId: string | null | undefined;
  disabled: boolean;
  matches: CustomerDuplicateMatchReadModel[];
  onCreateAnyway: () => void;
  onUseExisting: (customer: CustomerReadModel) => void;
}

/**
 * The customers that look like the one being made (U-25). "Usar existente" is the main action; making another one is
 * the way out, in outline. The sentence for the screen reader is the live region of the form, which was there before
 * this appeared: a region that arrives already full is not read. The heading takes the focus by code (never a button
 * of the panel) when the check ends and the focus was lost.
 */
function PossibleDuplicates({
  canUseExisting,
  currentCustomerId,
  disabled,
  matches,
  onCreateAnyway,
  onUseExisting,
}: DuplicatesProps) {
  return (
    <FieldGroup aria-labelledby="customer-duplicate-heading" className="gap-1">
      <h3
        className="focus-ring rounded-sm text-section"
        id="customer-duplicate-heading"
        tabIndex={-1}
      >
        Já existe cliente parecido
      </h3>
      <p className={SUPPORT_CLASS}>
        Use o que já existe ou crie outro. Nada é juntado.
      </p>
      <ul className="min-w-0 divide-y divide-border">
        {matches.map(({ customer, matchedBy }) => (
          <DuplicateCandidate
            customer={customer}
            disabled={disabled}
            isCurrent={customer.id === currentCustomerId}
            key={customer.id}
            matchedBy={matchedBy}
            onUseExisting={onUseExisting}
            usable={canUseExisting?.(customer) ?? true}
          />
        ))}
      </ul>
      <div className="pt-1">
        <Button
          disabled={disabled}
          onClick={onCreateAnyway}
          type="button"
          variant="outline"
        >
          Criar mesmo assim
        </Button>
      </div>
    </FieldGroup>
  );
}

interface CustomerFormProps {
  /** Which of the similar customers can be taken with "Usar existente"; without it, all of them. */
  canUseExisting?: (customer: CustomerReadModel) => boolean;
  /** Why the form cannot be saved yet: no phone and no e-mail (both fields marked) or an e-mail that is not one (only it marked). Shown beside the button. */
  contactError: ContactError | null;
  /** The customer the sale already has: an archived one is not told to be restored. */
  currentCustomerId?: string | null;
  draft: CustomerDraft;
  duplicateMatches: CustomerDuplicateMatchReadModel[];
  editingCustomer: CustomerReadModel | null;
  /** What the last action said: the dialog covers the top of the screen, so it is said here while it is open. */
  error: string | null;
  /** The focus goes here when an action ends while the form is open: the alert at the top of the form. */
  feedbackRef: Ref<HTMLDivElement>;
  /** Where the focus goes when the form closes: the notice, or the control that opened it. */
  finalFocus: () => HTMLElement | boolean;
  isPending: boolean;
  notice: string | null;
  onCancel: () => void;
  onChange: (field: keyof CustomerDraft, value: string) => void;
  /** The form has finished closing: the draft can be emptied without the form changing under the fade. */
  onClosed: () => void;
  onCreateAnyway: () => void;
  /** Esc and "Fechar": the form closes and what was typed is kept, in memory, for the next opening. */
  onDismiss: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUseExisting: (customer: CustomerReadModel) => void;
  open: boolean;
}

/**
 * The form of a new customer, or of the edit of one, in a dialog (the whole screen on a phone): the name, a phone or
 * an e-mail, and notes. Esc and "Fechar" close it and keep what was typed (in memory only: the next opening of the
 * same form brings it back); only "Cancelar" and a saved customer throw it away. Nothing closes while a save is on
 * its way, and a tap on the veil does nothing.
 */
export function CustomerForm({
  canUseExisting,
  contactError,
  currentCustomerId,
  draft,
  duplicateMatches,
  editingCustomer,
  error,
  feedbackRef,
  finalFocus,
  isPending,
  notice,
  onCancel,
  onChange,
  onClosed,
  onCreateAnyway,
  onDismiss,
  onSubmit,
  onUseExisting,
  open,
}: CustomerFormProps) {
  const [showRequired, setShowRequired] = useState(false);
  const nameRef = useRef<HTMLDivElement>(null);
  const nameMissing = draft.name.trim() === "";
  const nameError =
    showRequired && nameMissing ? NAME_REQUIRED_TEXT : undefined;
  const notesAtLimit = draft.notes.length >= MAX_CUSTOMER_NOTES_LENGTH;

  // opening the form starts without the "required" mark
  useEffect(() => {
    if (open) {
      setShowRequired(false);
    }
  }, [open]);

  const guarded = useGuardedDialog({
    busy: isPending,
    onClosed,
    onDismiss,
  });
  const handleName = useCallback(
    (value: string) => onChange("name", value),
    [onChange]
  );
  const handlePhone = useCallback(
    (value: string) => onChange("phone", value),
    [onChange]
  );
  const handleEmail = useCallback(
    (value: string) => onChange("email", value),
    [onChange]
  );
  const handleNotes = useCallback(
    (value: string) => onChange("notes", value),
    [onChange]
  );
  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (nameMissing) {
        setShowRequired(true);
        focusLater(() => nameRef.current?.querySelector("input")?.focus());
        return;
      }
      onSubmit(event);
    },
    [nameMissing, onSubmit]
  );

  return (
    <Dialog
      disablePointerDismissal
      onOpenChange={guarded.onOpenChange}
      onOpenChangeComplete={guarded.onOpenChangeComplete}
      open={open}
    >
      <DialogContent finalFocus={finalFocus} layout="form">
        <DialogForm onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>
              {editingCustomer ? "Editar cliente" : "Novo cliente"}
            </DialogTitle>
            {editingCustomer ? (
              <DialogDescription>
                Atualizado em {formatInstantDay(editingCustomer.updatedAt)}
              </DialogDescription>
            ) : null}
          </DialogHeader>
          <DialogBody>
            <ResultNotice
              error={error}
              notice={notice}
              regionRef={feedbackRef}
            />
            <div className="min-w-0" ref={nameRef}>
              <ProductTextField
                error={nameError}
                id="customer-name"
                label="Nome"
                maxLength={MAX_CUSTOMER_NAME_LENGTH}
                onChange={handleName}
                value={draft.name}
              />
            </div>
            <ContactGroup
              contactError={contactError}
              email={draft.email}
              onEmail={handleEmail}
              onPhone={handlePhone}
              phone={draft.phone}
            />
            {/* always in the tree, so the panel that appears after the check is announced (U-25) */}
            <p className="sr-only" role="status">
              {duplicateMatches.length > 0
                ? "Já existe cliente parecido. Use o que já existe ou crie outro."
                : ""}
            </p>
            {duplicateMatches.length > 0 ? (
              <PossibleDuplicates
                canUseExisting={canUseExisting}
                currentCustomerId={currentCustomerId}
                disabled={isPending}
                matches={duplicateMatches}
                onCreateAnyway={onCreateAnyway}
                onUseExisting={onUseExisting}
              />
            ) : null}
            {/* always in the tree, like the duplicates notice above, so the limit is read once when it appears */}
            <p className="sr-only" role="status">
              {notesAtLimit ? NOTES_LIMIT_TEXT : ""}
            </p>
            <ProductTextAreaField
              hint={notesAtLimit ? NOTES_LIMIT_TEXT : undefined}
              id="customer-notes"
              label="Observações"
              maxLength={MAX_CUSTOMER_NOTES_LENGTH}
              onChange={handleNotes}
              optional
              value={draft.notes}
            />
          </DialogBody>
          {contactError ? (
            <div className={FORM_NOTICE_CLASS}>
              <FieldError id="customer-contact-error">
                {contactError.text}
              </FieldError>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              disabled={isPending}
              onClick={onCancel}
              size="xl"
              type="button"
              variant="outline"
            >
              Cancelar
            </Button>
            <Button disabled={isPending} size="xl" type="submit">
              {submitText(
                isPending,
                editingCustomer !== null,
                "Cadastrar cliente"
              )}
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}
