import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import { type ChangeEvent, type Ref, useCallback } from "react";
import { UNIT_COST_EXAMPLE, UNIT_COST_LABEL } from "@/lib/cost-field-text";
import { escapeKeeps } from "@/lib/escape-keeps";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button } from "@/ui/button";
import { Field, FieldLabel } from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { InputGroup, InputGroupTextarea } from "@/ui/input-group";
import { LabeledValue } from "@/ui/labeled-value";
import { OptionalMark } from "@/ui/optional-mark";
import { ResultAlert } from "@/ui/result-notice";
import {
  DateField,
  describedBy,
  FieldTexts,
  QuantityStepper,
  SelectField,
  TextField,
} from "../sales/sale-fields";
import {
  costSummaryText,
  costUnitsText,
  MAX_COST_TEXT_LENGTH,
  type StockCommandState,
  type StockFailure,
  type StockFieldName,
  stepStockQuantity,
  stockConsequence,
  stockSummary,
  validateStockDraft,
  valuationApplies,
  WRITE_OFF_REASONS,
} from "./stock-command-model";
import { unitsText } from "./stock-target";

/** The fields of a stock command on the components of src/ui (ADR 0103), the sale screen's fields included. */

const NBSP = String.fromCharCode(0xa0);

/** The no-break space keeps the last two words together, so a narrow column never leaves one word alone. */
const UNIT_COST_HINT = `Em reais, por unidade. Obrigatório: alimenta o custo${NBSP}médio.`;
const DATE_HINT = `Dia do movimento, no horário da${NBSP}loja.`;

const FIELD_SUFFIX: Readonly<Record<StockFieldName, string>> = {
  occurredOn: "date",
  physicalQuantity: "physical",
  quantity: "quantity",
  reasonCode: "reason",
  reasonNote: "note",
  unitCost: "unit-cost",
  valuationUnitCost: "valuation",
};

/** The id of a field's control: the page focuses the first invalid one by it. */
export const stockFieldId = (prefix: string, field: StockFieldName) =>
  `${prefix}-${FIELD_SUFFIX[field]}`;

const REASON_OPTIONS = WRITE_OFF_REASONS.map(([code, label]) => ({
  id: code,
  label,
}));

interface NoteFieldProps {
  disabled: boolean;
  error: string | undefined;
  hint?: string | undefined;
  id: string;
  label: string;
  onChange: (value: string) => void;
  /** "Opcional" beside the label, in the same words on every form. */
  optional?: boolean | undefined;
  value: string;
}

function NoteField({
  disabled,
  error,
  hint,
  id,
  label,
  onChange,
  optional,
  value,
}: NoteFieldProps) {
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value),
    [onChange]
  );
  return (
    <Field className="min-w-0 md:col-span-2" data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>
        {label}
        {optional ? (
          <>
            {" "}
            <OptionalMark />
          </>
        ) : null}
      </FieldLabel>
      <InputGroup className="h-auto touch:h-auto items-stretch">
        <InputGroupTextarea
          aria-describedby={describedBy(id, error, hint)}
          aria-invalid={error ? true : undefined}
          disabled={disabled}
          id={id}
          onChange={handleChange}
          rows={3}
          value={value}
        />
      </InputGroup>
      <FieldTexts error={error} hint={hint} id={id} />
    </Field>
  );
}

interface EditFieldsProps {
  /** The form is off: reviewing, sending or locked. The choice list is not a native control, so it is told. */
  disabled: boolean;
  errors: Partial<Record<StockFieldName, string>>;
  onChange: (field: StockFieldName, value: string) => void;
  prefix: string;
  state: StockCommandState;
}

export function EditFields({
  disabled,
  errors,
  onChange,
  prefix,
  state,
}: EditFieldsProps) {
  const { draft, target } = state;
  const handleQuantity = useCallback(
    (value: string) => onChange("quantity", value),
    [onChange]
  );
  const handleUnitCost = useCallback(
    (value: string) => onChange("unitCost", value),
    [onChange]
  );
  const handlePhysical = useCallback(
    (value: string) => onChange("physicalQuantity", value),
    [onChange]
  );
  const handleValuation = useCallback(
    (value: string) => onChange("valuationUnitCost", value),
    [onChange]
  );
  const handleDate = useCallback(
    (value: string) => onChange("occurredOn", value),
    [onChange]
  );
  const handleReasonCode = useCallback(
    (value: string) => onChange("reasonCode", value),
    [onChange]
  );
  const handleReasonNote = useCallback(
    (value: string) => onChange("reasonNote", value),
    [onChange]
  );
  const id = (field: StockFieldName) => stockFieldId(prefix, field);

  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      {draft.action === "receive" ? (
        <>
          <QuantityStepper
            error={errors.quantity}
            id={id("quantity")}
            label="Quantidade recebida"
            less={stepStockQuantity(draft.quantity, -1, 1)}
            more={stepStockQuantity(draft.quantity, 1, 1)}
            onChange={handleQuantity}
            value={draft.quantity}
          />
          <TextField
            addon="R$"
            error={errors.unitCost}
            hint={UNIT_COST_HINT}
            id={id("unitCost")}
            inputMode="decimal"
            label={UNIT_COST_LABEL}
            maxLength={MAX_COST_TEXT_LENGTH}
            onChange={handleUnitCost}
            placeholder={UNIT_COST_EXAMPLE}
            value={draft.unitCost}
          />
        </>
      ) : null}
      {draft.action === "cost" ? (
        <>
          <p className="md:col-span-2">{costUnitsText(target.quantity)}</p>
          <TextField
            addon="R$"
            error={errors.valuationUnitCost}
            hint="Não dá para editar depois."
            id={id("valuationUnitCost")}
            inputMode="decimal"
            label={UNIT_COST_LABEL}
            maxLength={MAX_COST_TEXT_LENGTH}
            onChange={handleValuation}
            placeholder={UNIT_COST_EXAMPLE}
            value={draft.valuationUnitCost}
          />
        </>
      ) : null}
      {draft.action === "count" ? (
        <>
          <QuantityStepper
            error={errors.physicalQuantity}
            hint={`Saldo no sistema: ${unitsText(target.quantity)}. Informe o que você contou.`}
            id={id("physicalQuantity")}
            label="Quantidade contada"
            less={stepStockQuantity(draft.physicalQuantity, -1, 0)}
            more={stepStockQuantity(draft.physicalQuantity, 1, 0)}
            onChange={handlePhysical}
            value={draft.physicalQuantity}
          />
          {valuationApplies(target) ? (
            <TextField
              addon="R$"
              error={errors.valuationUnitCost}
              hint="Vale só se a quantidade contada for maior que zero."
              id={id("valuationUnitCost")}
              inputMode="decimal"
              label={UNIT_COST_LABEL}
              maxLength={MAX_COST_TEXT_LENGTH}
              onChange={handleValuation}
              optional
              placeholder={UNIT_COST_EXAMPLE}
              value={draft.valuationUnitCost}
            />
          ) : null}
        </>
      ) : null}
      {draft.action === "write_off" ? (
        <>
          <QuantityStepper
            error={errors.quantity}
            hint={`Saldo atual: ${unitsText(target.quantity)}.`}
            id={id("quantity")}
            label="Quantidade a baixar"
            less={stepStockQuantity(draft.quantity, -1, 1)}
            more={stepStockQuantity(draft.quantity, 1, 1)}
            onChange={handleQuantity}
            value={draft.quantity}
          />
          <SelectField
            disabled={disabled}
            error={errors.reasonCode}
            id={id("reasonCode")}
            label="Motivo da baixa"
            onChange={handleReasonCode}
            options={REASON_OPTIONS}
            placeholder="Escolha o motivo"
            value={draft.reasonCode}
          />
          <NoteField
            disabled={disabled}
            error={errors.reasonNote}
            id={id("reasonNote")}
            hint={draft.reasonCode === "other" ? "Diga o motivo." : undefined}
            label="Observação"
            onChange={handleReasonNote}
            optional={draft.reasonCode !== "other"}
            value={draft.reasonNote}
          />
        </>
      ) : null}
      {draft.action === "cost" ? null : (
        <DateField
          disabled={disabled}
          disabledReason="Só até hoje"
          error={errors.occurredOn}
          hint={DATE_HINT}
          id={id("occurredOn")}
          label="Data"
          max={state.today}
          onChange={handleDate}
          today={state.today}
          value={draft.occurredOn}
        />
      )}
    </div>
  );
}

export function FailureNotice({
  failure,
  ref,
}: {
  failure: StockFailure;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <ResultAlert ref={ref} tone="error">
      {failure.message}
    </ResultAlert>
  );
}

interface LockedNoticeProps {
  confirmingDiscard: boolean;
  failure: StockFailure;
  onDiscardCancel: () => void;
  onDiscardConfirm: () => void;
  /** The notice takes the focus itself (`tabIndex` `-1`): the buttons that led here are off or gone. */
  ref?: Ref<HTMLDivElement>;
}

/**
 * The outcome is unknown: the attempt is locked and only a retry (same command ID) or a discard goes on. The notice
 * says what happened; the retry and, last, the discard are buttons of the panel's row of actions, so the
 * retry is read and reached first. The second step of the discard (the question) is the notice's own.
 */
export function LockedNotice({
  confirmingDiscard,
  failure,
  onDiscardCancel,
  onDiscardConfirm,
  ref,
}: LockedNoticeProps) {
  return (
    <Alert
      className={ref ? "focus-ring" : undefined}
      onKeyDown={escapeKeeps(confirmingDiscard, onDiscardCancel)}
      ref={ref}
      tabIndex={ref ? -1 : undefined}
      variant="destructive"
    >
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription stacked>
        <p>{failure.message}</p>
        {confirmingDiscard ? (
          <>
            <p>
              <strong>Este movimento pode já ter sido registrado.</strong> Se
              você descartar e refizer, ele pode ficar duplicado. Descarte só
              depois de conferir o saldo e o último movimento.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button onClick={onDiscardCancel} type="button" variant="outline">
                Manter movimento
              </Button>
              <Button
                onClick={onDiscardConfirm}
                type="button"
                variant="destructive"
              >
                Descartar movimento
              </Button>
            </div>
          </>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/** What is about to be recorded, and what recording it means. */
export function Confirmation({ state }: { state: StockCommandState }) {
  const { body } = validateStockDraft(state.draft, state.target, state.today);
  if (body === null) {
    return null;
  }
  if (body.action === "cost") {
    return (
      <ResultAlert tone="warning">
        <MoneyText inline text={costSummaryText(body)} /> Vale também para as
        próximas vendas.
      </ResultAlert>
    );
  }
  return (
    <>
      <dl className="grid gap-2 border-border border-t pt-3 text-support sm:grid-cols-2">
        {stockSummary(body, state.target).map((line) => (
          <LabeledValue key={line.label} label={line.label}>
            <span className="font-medium">
              {/* A total too long for a 320 px line wraps instead of being clipped. */}
              <MoneyText
                amountClassName="whitespace-normal"
                text={line.value}
              />
            </span>
          </LabeledValue>
        ))}
      </dl>
      <ResultAlert tone="warning">{stockConsequence(state.action)}</ResultAlert>
    </>
  );
}
