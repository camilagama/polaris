import type {
  ExpenseCategoryReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import {
  type ComponentProps,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Block } from "@/ui/block";
import { FactLine } from "@/ui/fact-line";
import { DropdownMenuItem } from "@/ui/dropdown-menu";
import { ListBlock } from "@/ui/list-block";
import { Money } from "@/ui/money";
import { H2_CLASS } from "@/ui/title-class";
import { RowMenu } from "@/ui/row-menu";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import {
  browserConnection,
  useConnectionOnline,
  useConnectionReturn,
} from "../lib/browser-connection";
import { quantityText } from "../lib/count-text";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { formatBrlAmount, formatCalendarDate } from "../lib/format";
import { orpcClient } from "../lib/orpc";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { ListNote, LoadError } from "./expense-fields";
import { focusNoticeIfFocusLost } from "./notice-focus";
import { ExpenseRuleForm } from "./expense-rule-form";
import {
  type RuleCreateInput,
  type RuleDraft,
  ruleCreatedText,
  ruleFrequencyLabel,
} from "./expense-rule-model";
import { type CommandOutcome, useCommandRunner } from "./use-command-runner";
import { type ExpenseRulesState, useExpenseRules } from "./use-expense-rules";
import { FormDialogFrame } from "./form-dialog-frame";
import { useFormDialog } from "./use-form-dialog";
import { useUnansweredEdits } from "./use-unanswered-edits";
import { ResultAlert } from "@/ui/result-notice";

interface ExpenseRulesPanelProps {
  /** Every category, archived ones included. */
  categories: readonly ExpenseCategoryReadModel[];
  /** False until the part has been in front once: no read of the rules before. */
  enabled: boolean;
  /**
   * Called after a rule changed (or turned out stale): the page reloads the
   * expense list, because the server generates the occurrences that fell due
   * when the list is read.
   */
  onChanged: () => Promise<void>;
  /** Whether the notice of a failed read of the rules is in this part. */
  onReadFailedChange?: ((failed: boolean) => void) | undefined;
  /** Called with the "Tentar novamente" of that notice, for what the page reads again along with the rules. */
  onRetry?: (() => void) | undefined;
  /** Whether the form of this part is open or keeps something typed, for the sentence of the offline strip. */
  onTypingHeld?: ((held: boolean) => void) | undefined;
  organizationId: string;
  /** The title of the screen: it takes the focus when the notice of a failed read leaves under the retry button. */
  titleRef?: RefObject<HTMLElement | null>;
  /** The organization's today, YYYY-MM-DD. */
  today: string;
}

function nextOccurrenceText(rule: ExpenseRuleReadModel): string {
  if (rule.nextOccurrenceOn === null) {
    return "Série encerrada";
  }
  if (rule.status === "archived") {
    return "Geração suspensa até retomar";
  }
  return `Próxima: ${formatCalendarDate(rule.nextOccurrenceOn)}`;
}

export function ruleCountLabel(count: number): string {
  return quantityText(count, "despesa recorrente", "despesas recorrentes");
}

interface RuleCardProps {
  busyKey: string | null;
  onEdit: (rule: ExpenseRuleReadModel) => void;
  onToggle: (rule: ExpenseRuleReadModel) => void;
  rule: ExpenseRuleReadModel;
}

function RuleCard({ busyKey, onEdit, onToggle, rule }: RuleCardProps) {
  const paused = rule.status === "archived";
  const handleEdit = useCallback(() => onEdit(rule), [onEdit, rule]);
  const online = useConnectionOnline();
  const handleToggle = useCallback(() => {
    if (online) {
      onToggle(rule);
    }
  }, [online, onToggle, rule]);
  const isBusy = busyKey !== null;
  const thisBusy = busyKey === `rule-toggle:${rule.id}`;
  const toggleLabel = paused ? "Retomar" : "Pausar";

  return (
    <ListBlock.Row
      className="grid items-stretch gap-x-4 gap-y-2 min-[30rem]:grid-cols-[minmax(0,1fr)_auto] min-[30rem]:items-center"
      data-rule-id={rule.id}
    >
      <div className="grid min-w-0 gap-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className={H2_CLASS}>{rule.description}</h3>
          {paused ? <Badge variant="secondary">Pausada</Badge> : null}
        </div>
        <p
          className={cn(
            SUPPORT_CLASS,
            "overflow-hidden [overflow-wrap:anywhere]"
          )}
        >
          <FactLine
            facts={[
              {
                key: "frequency",
                content: ruleFrequencyLabel(rule.frequency),
              },
              { key: "category", content: rule.categoryName },
              { key: "next", content: nextOccurrenceText(rule) },
            ]}
          />
        </p>
        {thisBusy ? (
          <p className={SUPPORT_CLASS} role="status">
            {paused ? "Retomando…" : "Pausando…"}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 min-[30rem]:justify-end">
        <p className="whitespace-nowrap font-semibold text-value-md">
          <Money text={formatBrlAmount(rule.amount)} />
        </p>
        <div className="flex flex-wrap items-center gap-2 touch:gap-3">
          <Button
            aria-label={`Editar despesa recorrente ${rule.description}`}
            data-rule-edit=""
            disabled={isBusy}
            onClick={handleEdit}
            size="sm"
            type="button"
            variant="outline"
          >
            Editar
          </Button>
          <RowMenu
            disabled={isBusy}
            label={`Mais ações para ${rule.description}`}
          >
            <DropdownMenuItem
              {...connectionControlProps(online)}
              aria-label={`${toggleLabel} despesa recorrente ${rule.description}`}
              closeOnClick={online}
              onClick={handleToggle}
            >
              {toggleLabel}
            </DropdownMenuItem>
          </RowMenu>
        </div>
      </div>
    </ListBlock.Row>
  );
}

interface RuleListProps {
  busyKey: string | null;
  onEdit: (rule: ExpenseRuleReadModel) => void;
  onRetry: () => void;
  onToggle: (rule: ExpenseRuleReadModel) => void;
  retryFocus: Pick<ComponentProps<typeof LoadError>, "onBlur" | "onFocus">;
  rules: readonly ExpenseRuleReadModel[];
  state: ExpenseRulesState;
  view: RuleView;
}

type RuleView = "active" | "archived";

const VIEW_OPTIONS: ReadonlyArray<readonly [RuleView, string]> = [
  ["active", "Ativas"],
  ["archived", "Pausadas"],
];

export function emptyRulesText(
  total: number,
  view: RuleView = "active"
): string {
  if (total === 0) {
    return "Nenhuma despesa recorrente.";
  }
  return view === "archived"
    ? "Nenhuma despesa recorrente pausada."
    : "Todas as despesas recorrentes estão pausadas.";
}

function RuleList({
  busyKey,
  onEdit,
  onRetry,
  onToggle,
  retryFocus,
  rules,
  state,
  view,
}: RuleListProps) {
  const visible = rules.filter((rule) => rule.status === view);
  return (
    <div aria-busy={state.isLoading} className="grid gap-2">
      {state.error ? (
        <LoadError
          busy={state.isLoading}
          message={state.error}
          onBlur={retryFocus.onBlur}
          onFocus={retryFocus.onFocus}
          onRetry={onRetry}
        />
      ) : null}
      {state.isLoading && rules.length === 0 ? (
        <ListNote loading>Carregando despesas recorrentes…</ListNote>
      ) : null}
      {!state.isLoading && visible.length === 0 && state.error === null ? (
        <ListNote>{emptyRulesText(rules.length, view)}</ListNote>
      ) : null}
      {visible.length > 0 ? (
        <ListBlock
          count={ruleCountLabel(visible.length)}
          state="rows"
          title="Despesas recorrentes"
        >
          {visible.map((rule) => (
            <RuleCard
              busyKey={busyKey}
              key={rule.id}
              onEdit={onEdit}
              onToggle={onToggle}
              rule={rule}
            />
          ))}
        </ListBlock>
      ) : null}
    </div>
  );
}

interface RuleCommandsInput {
  onChanged: () => Promise<void>;
  organizationId: string;
  reload: () => Promise<boolean>;
  upsert: (rule: ExpenseRuleReadModel) => void;
}

function useRuleCommands({
  onChanged,
  organizationId,
  reload,
  upsert,
}: RuleCommandsInput) {
  const { busy, clearFeedback, feedback, rereadConfirmer, run } =
    useCommandRunner();
  const { forget: forgetUnanswered, send: sendEdit } = useUnansweredEdits();

  /** The notice of a write that may have been saved comes after this read, with the busy key still on. */
  const readAfterDoubt = useCallback(async () => {
    await onChanged();
    await reload();
  }, [onChanged, reload]);

  /** Anything but a plain failure may have changed what the list shows. */
  const settle = useCallback(
    async (outcome: CommandOutcome) => {
      const confirmReread = rereadConfirmer();
      if (outcome !== "failed") {
        await onChanged();
        const read = await reload();
        if (outcome === "conflict" && read) {
          confirmReread();
        }
      }
      return outcome;
    },
    [onChanged, reload, rereadConfirmer]
  );

  const save = useCallback(
    async (target: ExpenseRuleReadModel | null, input: RuleCreateInput) =>
      settle(
        await run(
          target ? `rule-save:${target.id}` : "rule-create",
          "rule-save",
          async () => {
            if (target) {
              const { answer, nothingChanged } = await sendEdit(
                target.id,
                "rule-save",
                () =>
                  orpcClient.expense.updateRule({
                    amount: input.amount,
                    categoryId: input.categoryId,
                    description: input.description,
                    endsOn: input.endsOn,
                    expectedVersion: target.version,
                    id: target.id,
                    organizationId,
                    payee: input.payee,
                  })
              );
              upsert(answer.rule);
              return nothingChanged
                ? NOTHING_CHANGED_TEXT
                : "Recorrente atualizada.";
            }
            const created = await orpcClient.expense.createRule({
              ...input,
              organizationId,
            });
            upsert(created);
            return ruleCreatedText(created.generatedCount);
          },
          undefined,
          readAfterDoubt
        )
      ),
    [organizationId, readAfterDoubt, run, sendEdit, settle, upsert]
  );

  /** `onAccepted` runs with the answer, before the reads that follow it: the new row can be opened during them. */
  const toggle = useCallback(
    async (rule: ExpenseRuleReadModel, onAccepted: () => void) => {
      const pausing = rule.status === "active";
      const input = {
        expectedVersion: rule.version,
        id: rule.id,
        organizationId,
      };
      return settle(
        await run(
          `rule-toggle:${rule.id}`,
          pausing ? "rule-archive" : "rule-restore",
          async () => {
            const result = pausing
              ? await orpcClient.expense.archiveRule(input)
              : await orpcClient.expense.restoreRule(input);
            onAccepted();
            upsert(result.rule);
            if (pausing) {
              return "Recorrente pausada.";
            }
            return result.rule.nextOccurrenceOn === null
              ? "Recorrente retomada."
              : `Recorrente retomada. Próxima em ${formatCalendarDate(result.rule.nextOccurrenceOn)}.`;
          },
          undefined,
          readAfterDoubt
        )
      );
    },
    [organizationId, readAfterDoubt, run, settle, upsert]
  );

  return {
    busy,
    clearFeedback,
    feedback,
    forgetUnanswered,
    save,
    toggle,
  };
}

function RulesIntro() {
  return (
    <p className={SUPPORT_CLASS}>
      Cada ocorrência vira uma despesa comum na data. Editar muda só as
      próximas; retomar depois de pausar não lança os períodos da pausa.
    </p>
  );
}

/** What opened the form (or, when its row left the list, the button of a new one): "Nova despesa recorrente" or the "Editar" of the rule. */
function ruleFormOrigin(next: ExpenseRuleReadModel | "new") {
  return next === "new"
    ? () => document.querySelector<HTMLElement>("[data-rule-new]")
    : () =>
        document.querySelector<HTMLElement>(
          `[data-rule-id="${next.id}"] [data-rule-edit]`
        ) ?? document.querySelector<HTMLElement>("[data-rule-new]");
}

/** The Recorrentes part of the Despesas tab: rules that launch an expense every week, month or year. */
export function ExpenseRulesPanel({
  categories,
  enabled,
  onChanged,
  onReadFailedChange,
  onRetry,
  onTypingHeld,
  organizationId,
  titleRef,
  today,
}: ExpenseRulesPanelProps) {
  const { reload, state, upsert } = useExpenseRules(organizationId, enabled);
  const retryFocus = useFocusTitleWhenGone<HTMLElement>(state.error !== null);
  const retryTitle = retryFocus.title;
  useLayoutEffect(() => {
    retryTitle.current = titleRef?.current ?? null;
  });
  const readFailed = state.error !== null;
  // before the paint: the page takes its own notice out as this one comes in
  useLayoutEffect(() => {
    onReadFailedChange?.(readFailed);
  }, [onReadFailedChange, readFailed]);
  const { busy, clearFeedback, feedback, forgetUnanswered, save, toggle } =
    useRuleCommands({
      onChanged,
      organizationId,
      reload,
      upsert,
    });
  // only the rules that are not on screen; a part never opened has asked for none
  useConnectionReturn(() => {
    if (state.error !== null && state.rules.length === 0) {
      reload();
    }
  });
  const [view, setView] = useState<RuleView>("active");
  const form = useFormDialog<ExpenseRuleReadModel, RuleDraft>({
    busy: busy !== null,
    onOpen: clearFeedback,
    originOf: ruleFormOrigin,
  });
  const {
    close: closeForm,
    editing,
    followOwnChange,
    keepsEdit,
    openForm,
  } = form;
  const handleEdit = useCallback(
    (rule: ExpenseRuleReadModel) => {
      if (!keepsEdit(rule.id)) {
        forgetUnanswered(rule.id);
      }
      openForm(rule);
    },
    [forgetUnanswered, keepsEdit, openForm]
  );
  const typingHeld = form.open || form.hasDraft;
  useEffect(() => {
    onTypingHeld?.(typingHeld);
  }, [onTypingHeld, typingHeld]);
  const handleNew = useCallback(() => openForm("new"), [openForm]);
  const handleRetry = useCallback(() => {
    reload();
    onRetry?.();
  }, [onRetry, reload]);

  const handleSave = useCallback(
    async (input: RuleCreateInput) => {
      const outcome = await save(editing, input);
      // a new rule is born active: seen from "Pausadas", it would not be on the list
      if (outcome === "ok" && editing === null) {
        setView("active");
      }
      if (outcome !== "failed") {
        closeForm();
      }
      return outcome === "ok";
    },
    [closeForm, editing, save]
  );
  const noticeRef = useRef<HTMLDivElement>(null);
  const handleToggle = useCallback(
    async (rule: ExpenseRuleReadModel) => {
      if (!browserConnection.isOnline()) {
        return;
      }
      const outcome = await toggle(rule, () => followOwnChange(rule));
      if (outcome !== "failed" && editing?.id === rule.id) {
        closeForm();
      }
      focusNoticeIfFocusLost(noticeRef, `[data-rule-id="${rule.id}"]`);
    },
    [closeForm, editing?.id, followOwnChange, toggle]
  );
  const isSaving =
    busy === "rule-create" || (busy?.startsWith("rule-save:") ?? false);

  return (
    <Block className={REGISTRY_LIST_WIDTH} variant="plain">
      <RulesIntro />
      {/* while the form is open it covers this part of the screen: what the commands say is said inside it */}
      {form.open || !feedback ? null : (
        <ResultAlert ref={noticeRef} tone={feedback.kind}>
          {feedback.text}
        </ResultAlert>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <SegmentedFilter
          disabled={busy !== null}
          label="Estado das despesas recorrentes"
          onSelect={setView}
          options={VIEW_OPTIONS}
          value={view}
        />
        <Button
          className="ml-auto h-auto min-h-ctl-md max-w-full whitespace-normal py-1 text-center"
          data-rule-new=""
          disabled={busy !== null}
          onClick={handleNew}
          type="button"
          variant="outline"
        >
          <PlusIcon aria-hidden="true" data-icon="inline-start" />
          Nova despesa recorrente
        </Button>
      </div>
      <FormDialogFrame form={form}>
        <ExpenseRuleForm
          categories={categories}
          disabled={busy !== null}
          editing={editing}
          feedback={feedback?.kind === "error" ? feedback : null}
          key={form.formKey}
          keptDraft={form.keptDraft}
          onCancel={closeForm}
          onDraftChange={form.onDraftChange}
          onSave={handleSave}
          saving={isSaving}
          today={today}
        />
      </FormDialogFrame>
      <RuleList
        busyKey={busy}
        onEdit={handleEdit}
        onRetry={handleRetry}
        onToggle={handleToggle}
        retryFocus={retryFocus}
        rules={state.rules}
        state={state}
        view={view}
      />
    </Block>
  );
}
