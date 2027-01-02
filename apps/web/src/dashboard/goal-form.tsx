import type { GoalReadModel } from "@polaris/contracts";
import {
  MAX_GOAL_NAME_LENGTH,
  MAX_GOAL_PERIOD_DAYS,
} from "@polaris/domain/goals/goal";
import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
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
import type { DateRange, RangePreset } from "@/ui/date-values";
import { Field, FieldLabel } from "@/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/ui/select";
import {
  ConnectionRequiredDialogNotice,
  connectionControlProps,
  connectionDialogReasonId,
} from "../app-shell/connection-required-notice";
import { ExpenseTextField } from "../expenses/expense-fields";
import { formatMonthLabel, monthOfDay } from "../expenses/expense-model";
import type { Feedback } from "../expenses/use-command-runner";
import { useConnectionOnline } from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { isOneOf } from "../lib/is-one-of";
import { SAVE_CHANGES_TEXT, SAVING_TEXT } from "../lib/save-text";
import { isDraftChanged, useHoldSwap } from "../lib/unsent-work";
import { useKeptDraft } from "../lib/use-kept-draft";
import { LimitLeaveScope } from "../subscription/limit-help";
import { DateRangeField, describedBy, FieldTexts } from "../sales/sale-fields";
import {
  endedPeriodError,
  GOAL_DRAFT_FIELDS,
  GOAL_KIND_OPTIONS,
  type GoalCreateInput,
  type GoalDraft,
  type GoalDraftErrors,
  type GoalDraftField,
  type GoalEditErrors,
  type GoalEditInput,
  type GoalKind,
  goalKindHint,
  goalTargetInputText,
  goalTitle,
  lastGoalFill,
  newGoalDraft,
  validateGoalDraft,
  validateGoalEdit,
} from "./goal-model";
import { ResultAlert } from "@/ui/result-notice";

const PERIOD_HELP = `O período pode ter no máximo ${MAX_GOAL_PERIOD_DAYS} dias.`;
const LAST_GOAL_HELP = "Igual à sua última meta. Mude se quiser.";
const SAVE_NEEDS_CONNECTION = "Salvar a meta precisa de conexão.";

/** The amount of a money goal carries its "R$"; a count says what it counts in the label. */
function targetLabel(kind: GoalKind): string {
  return kind === "sale_count"
    ? "Valor da meta (número de vendas)"
    : "Valor da meta";
}

function targetAddon(kind: GoalKind): string | undefined {
  return kind === "sale_count" ? undefined : "R$";
}

function targetPlaceholder(kind: GoalKind): string {
  return kind === "sale_count" ? "50" : "Ex.: 5.000,00";
}

function targetInputMode(kind: GoalKind): "decimal" | "numeric" {
  return kind === "sale_count" ? "numeric" : "decimal";
}

const KIND_ITEMS = GOAL_KIND_OPTIONS.map((option) => ({
  label: option.label,
  value: option.key,
}));

interface GoalKindSelectProps {
  disabled: boolean;
  error: string | undefined;
  id: string;
  onChange: (kind: GoalKind) => void;
  value: GoalKind;
}

/** "O que medir": what the goal measures, with the hint of the one chosen under the field. */
function GoalKindSelect({
  disabled,
  error,
  id,
  onChange,
  value,
}: GoalKindSelectProps) {
  const handleChange = useCallback(
    (next: GoalKind | null) => {
      if (next) {
        onChange(next);
      }
    },
    [onChange]
  );
  const hint = goalKindHint(value);
  const labelId = `${id}-label`;
  return (
    <Field className="min-w-0" data-invalid={Boolean(error)}>
      <FieldLabel id={labelId}>O que medir</FieldLabel>
      <Select
        disabled={disabled}
        items={KIND_ITEMS}
        onValueChange={handleChange}
        value={value}
      >
        <SelectTrigger
          aria-describedby={describedBy(id, error, hint)}
          aria-invalid={error ? true : undefined}
          aria-labelledby={labelId}
          className="w-full min-w-0"
          id={id}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {KIND_ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldTexts error={error} hint={hint} id={id} />
    </Field>
  );
}

// --------------------------------------------------------------------- create

interface GoalCreateFormProps {
  disabled: boolean;
  /** What the last command said while the form is open: the dialog covers the top of the screen. */
  feedback: Feedback | null;
  /** Under the error: what goes with the plan's limit (corte 1.6, L5). */
  feedbackExtra?: ReactNode | undefined;
  /** The error takes the focus through it (the plan's limit). */
  feedbackRef?: Ref<HTMLDivElement> | undefined;
  /** Where the focus goes when the form closes: what opened it. */
  finalFocus: () => HTMLElement | boolean;
  /** What was typed and kept when the form was closed by Esc or "Fechar". */
  keptDraft?: GoalDraft | undefined;
  /** The month on screen (YYYY-MM): the period starts as that whole month. */
  month: string;
  onCancel: () => void;
  /** Every change of the draft, so the panel can keep it when the form closes; `null` while it is as it started. */
  onDraftChange: (draft: GoalDraft | null) => void;
  /** Esc and "Fechar": the form closes and what was typed is kept, in memory, for the next opening. */
  onDismiss: () => void;
  /** Resolves true when the goal was created. */
  onSave: (input: GoalCreateInput) => Promise<boolean>;
  open: boolean;
  /** The goals as read, where a new one takes its type and value from; empty while the list is not known. */
  readGoals?: readonly GoalReadModel[] | undefined;
  saving: boolean;
  /** The organization's today, YYYY-MM-DD. */
  today: string;
}

function createId(field: GoalDraftField): string {
  return `goal-create-${field}`;
}

type GoalCreateContentProps = Omit<
  GoalCreateFormProps,
  "finalFocus" | "onDismiss" | "open"
>;

const PERIOD_ID = "goal-create-period";
// "Mês passado" would make a goal that is born ended, and "7 dias" looks back where a goal usually looks ahead
const PERIOD_SHORTCUTS: readonly RangePreset[] = ["hoje", "este-mes"];

/** The two ends of the period are one control: the error of either one focuses it. */
function controlId(field: GoalDraftField): string {
  return field === "startsOn" || field === "endsOn"
    ? PERIOD_ID
    : createId(field);
}

/**
 * Creates a goal, in a dialog (the whole screen on a phone). Esc and "Fechar" are "Cancelar" (nothing closes while a
 * save is on its way), and a tap on the veil does nothing, so what was typed is not lost by a slip. The content lives
 * only while the dialog does, so each opening starts from the month on screen.
 */
export function GoalCreateForm({
  finalFocus,
  onCancel,
  onDismiss,
  open,
  ...content
}: GoalCreateFormProps) {
  const { saving } = content;
  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!(next || saving)) {
        onDismiss();
      }
    },
    [onDismiss, saving]
  );
  return (
    <Dialog disablePointerDismissal onOpenChange={handleOpenChange} open={open}>
      <DialogContent finalFocus={finalFocus} layout="form">
        {/* "Conhecer o Pro" closes the form as Esc does, keeping the draft (corte 1.6, AC-7) */}
        <LimitLeaveScope value={onDismiss}>
          <GoalCreateContent onCancel={onCancel} {...content} />
        </LimitLeaveScope>
      </DialogContent>
    </Dialog>
  );
}

function GoalCreateContent({
  disabled,
  feedback,
  feedbackExtra,
  feedbackRef,
  keptDraft,
  month,
  onCancel,
  onDraftChange,
  onSave,
  readGoals = [],
  saving,
  today,
}: GoalCreateContentProps) {
  const lastGoal = lastGoalFill(readGoals);
  const { draft, setDraft } = useKeptDraft({
    // what a form opened now would bring anyway is not something to keep
    isChanged: (next, initial) =>
      isDraftChanged(
        next.fromLastGoal &&
          next.kind === lastGoal?.kind &&
          next.target === lastGoal.target
          ? { ...next, kind: initial.kind, target: initial.target }
          : next,
        initial
      ),
    kept: keptDraft,
    start: () => newGoalDraft(month),
    onDraftChange,
  });
  const [errors, setErrors] = useState<GoalDraftErrors>({});
  const online = useConnectionOnline();
  // until the person touches the form, it follows the last goal, which may be read after the dialog opened (`?meta=nova`)
  const [touched, setTouched] = useState(keptDraft !== undefined);
  const shown = touched ? draft : { ...draft, ...lastGoal };
  const change = useCallback(
    (changes: Partial<GoalDraft>) => {
      setTouched(true);
      setDraft({ ...shown, ...changes });
    },
    [setDraft, shown]
  );

  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const { name, value } = event.currentTarget;
      if (!isOneOf(GOAL_DRAFT_FIELDS, name)) {
        return;
      }
      change(
        name === "target"
          ? { fromLastGoal: false, target: value }
          : { [name]: value }
      );
      setErrors((current) => ({ ...current, [name]: undefined }));
    },
    [change]
  );
  const handlePeriod = useCallback(
    (range: DateRange | null) => {
      change({ endsOn: range?.to ?? "", startsOn: range?.from ?? "" });
      setErrors((current) => ({
        ...current,
        endsOn: undefined,
        startsOn: undefined,
      }));
    },
    [change]
  );
  const handleKind = useCallback(
    (kind: GoalKind) => {
      // picking the type already there touches nothing
      if (kind !== shown.kind) {
        change({ fromLastGoal: false, kind });
      }
      setErrors((current) => ({ ...current, kind: undefined }));
    },
    [change, shown.kind]
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      // what was sent stays on the form, even if the read after a refusal no longer offers it
      change({});
      const result = validateGoalDraft(shown, today);
      const found = { ...result.errors };
      if (!(found.startsOn || found.endsOn)) {
        found.endsOn = endedPeriodError(shown.endsOn, today) ?? undefined;
      }
      const first = GOAL_DRAFT_FIELDS.find((field) => found[field]);
      if (first) {
        setErrors(found);
        focusLater(() => document.getElementById(controlId(first))?.focus());
        return;
      }
      if (online && result.input) {
        await onSave(result.input);
      }
    },
    [change, onSave, online, shown, today]
  );

  return (
    <DialogForm onSubmit={handleSubmit}>
      <DialogHeader>
        <DialogTitle>Nova meta</DialogTitle>
        <DialogDescription>
          Começa em{" "}
          {formatMonthLabel(
            shown.startsOn ? monthOfDay(shown.startsOn) : month
          )}{" "}
          e mede os mesmos números do Resultado.
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        {feedback ? (
          <ResultAlert
            extra={feedbackExtra}
            ref={feedbackRef}
            tone={feedback.kind}
          >
            {feedback.text}
          </ResultAlert>
        ) : null}
        <GoalKindSelect
          disabled={disabled}
          error={errors.kind}
          id={createId("kind")}
          onChange={handleKind}
          value={shown.kind}
        />
        <ExpenseTextField
          disabled={disabled}
          error={errors.name}
          id={createId("name")}
          label="Nome"
          maxLength={MAX_GOAL_NAME_LENGTH}
          name="name"
          onChange={handleChange}
          optional
          value={shown.name}
        />
        <DateRangeField
          disabled={disabled}
          error={errors.startsOn ?? errors.endsOn}
          from={shown.startsOn}
          hint={PERIOD_HELP}
          id={PERIOD_ID}
          label="Período da meta"
          onChange={handlePeriod}
          shortcuts={PERIOD_SHORTCUTS}
          to={shown.endsOn}
          today={today}
        />
        <ExpenseTextField
          addon={targetAddon(shown.kind)}
          disabled={disabled}
          error={errors.target}
          hint={shown.fromLastGoal ? LAST_GOAL_HELP : undefined}
          id={createId("target")}
          inputMode={targetInputMode(shown.kind)}
          label={targetLabel(shown.kind)}
          name="target"
          onChange={handleChange}
          placeholder={targetPlaceholder(shown.kind)}
          value={shown.target}
        />
      </DialogBody>
      <ConnectionRequiredDialogNotice online={online}>
        {SAVE_NEEDS_CONNECTION}
      </ConnectionRequiredDialogNotice>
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
          disabled={disabled}
          size="xl"
          type="submit"
        >
          {saving ? SAVING_TEXT : "Criar meta"}
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}

// ----------------------------------------------------------------------- edit

interface GoalEditFormProps {
  disabled: boolean;
  goal: GoalReadModel;
  /** What the failed save said: shown inside the dialog, over the fields, which keep what was typed. */
  feedback?: Feedback | null | undefined;
  /** The heading of the dialog the form lives in (its title); the form alone has none. */
  header?: ReactNode;
  onCancel: () => void;
  /** Resolves true when the goal was saved. */
  onSave: (input: GoalEditInput) => Promise<boolean>;
  saving: boolean;
}

function editId(goal: GoalReadModel, field: "name" | "target"): string {
  return `goal-edit-${goal.id}-${field}`;
}

/** Changes the name and the target of an active goal, in the dialog of "Nova meta"; what it measures and its period stay. */
export function GoalEditForm({
  disabled,
  feedback,
  goal,
  header,
  onCancel,
  onSave,
  saving,
}: GoalEditFormProps) {
  const [name, setName] = useState(goal.name ?? "");
  const [target, setTarget] = useState(goalTargetInputText(goal));
  const [errors, setErrors] = useState<GoalEditErrors>({});
  const feedbackRef = useRef<HTMLDivElement>(null);
  const online = useConnectionOnline();
  // the save that failed leaves the fields as typed: the focus goes to what it said, since the button that sent it was off
  useEffect(() => {
    if (feedback) {
      feedbackRef.current?.focus();
    }
  }, [feedback]);
  useHoldSwap(
    name !== (goal.name ?? "") || target !== goalTargetInputText(goal)
  );

  const handleName = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setName(event.currentTarget.value);
    setErrors((current) => ({ ...current, name: undefined }));
  }, []);
  const handleTarget = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setTarget(event.currentTarget.value);
    setErrors((current) => ({ ...current, target: undefined }));
  }, []);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const result = validateGoalEdit(goal.kind, { name, target });
      if (result.input === null) {
        setErrors(result.errors);
        const first = result.errors.name ? "name" : "target";
        focusLater(() => document.getElementById(editId(goal, first))?.focus());
        return;
      }
      if (online) {
        await onSave(result.input);
      }
    },
    [goal, name, onSave, online, target]
  );

  return (
    <DialogForm
      aria-label={`Editar ${goalTitle(goal)}`}
      onSubmit={handleSubmit}
    >
      {header}
      <DialogBody>
        {feedback ? (
          <ResultAlert ref={feedbackRef} tone={feedback.kind}>
            {feedback.text}
          </ResultAlert>
        ) : null}
        <ExpenseTextField
          disabled={disabled}
          error={errors.name}
          id={editId(goal, "name")}
          label="Nome"
          maxLength={MAX_GOAL_NAME_LENGTH}
          name="name"
          onChange={handleName}
          optional
          value={name}
        />
        <ExpenseTextField
          addon={targetAddon(goal.kind)}
          disabled={disabled}
          error={errors.target}
          hint="Você pode mudar o valor depois. A mudança fica registrada."
          id={editId(goal, "target")}
          inputMode={targetInputMode(goal.kind)}
          label={targetLabel(goal.kind)}
          name="target"
          onChange={handleTarget}
          placeholder={targetPlaceholder(goal.kind)}
          value={target}
        />
      </DialogBody>
      <ConnectionRequiredDialogNotice online={online}>
        {SAVE_NEEDS_CONNECTION}
      </ConnectionRequiredDialogNotice>
      <DialogFooter>
        <Button
          disabled={disabled}
          onClick={onCancel}
          size="xl"
          type="button"
          variant="outline"
        >
          Cancelar edição
        </Button>
        <Button
          {...connectionControlProps(online, connectionDialogReasonId)}
          disabled={disabled}
          size="xl"
          type="submit"
        >
          {saving ? SAVING_TEXT : SAVE_CHANGES_TEXT}
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}
