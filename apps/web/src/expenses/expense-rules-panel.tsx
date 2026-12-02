import type {
  ExpenseCategoryReadModel,
  ExpenseRuleReadModel,
} from "@polaris/contracts";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import { useCallback, useState } from "react";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Block } from "@/ui/block";
import { Dialog, DialogContent } from "@/ui/dialog";
import { DropdownMenuItem } from "@/ui/dropdown-menu";
import { Money } from "@/ui/money";
import { RowMenu } from "@/ui/row-menu";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import { formatBrlAmount, formatCalendarDate } from "../lib/format";
import { orpcClient } from "../lib/orpc";
import { ListNote, LoadError } from "./expense-fields";
import { expenseGroupLabel } from "./expense-model";
import { ExpenseRuleForm } from "./expense-rule-form";
import {
  type RuleCreateInput,
  type RuleDraft,
  ruleFrequencyLabel,
} from "./expense-rule-model";
import { type CommandOutcome, useCommandRunner } from "./use-command-runner";
import { type ExpenseRulesState, useExpenseRules } from "./use-expense-rules";
import { useFormDialog } from "./use-form-dialog";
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
  organizationId: string;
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

function scheduleText(rule: ExpenseRuleReadModel): string {
  const start = `Começa em ${formatCalendarDate(rule.startsOn)}`;
  return rule.endsOn
    ? `${start} · Termina em ${formatCalendarDate(rule.endsOn)}`
    : start;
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
    <article
      className="grid gap-x-4 gap-y-2 py-3 min-[30rem]:grid-cols-[minmax(0,1fr)_auto] min-[30rem]:items-center"
      data-rule-id={rule.id}
    >
      <div className="grid min-w-0 gap-0.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="font-medium [overflow-wrap:anywhere]">
            {rule.description}
          </h3>
          {paused ? <Badge variant="secondary">Pausada</Badge> : null}
        </div>
        <p className="text-muted-foreground text-support [overflow-wrap:anywhere]">
          {ruleFrequencyLabel(rule.frequency)} · {rule.categoryName} ·{" "}
          {expenseGroupLabel(rule.categoryGroup)}
          {rule.payee ? ` · ${rule.payee}` : ""}
        </p>
        <p className="text-muted-foreground text-support">
          {scheduleText(rule)}
        </p>
        <p className="text-muted-foreground text-support">
          {nextOccurrenceText(rule)}
        </p>
        {thisBusy ? (
          <p className="text-muted-foreground text-support" role="status">
            {paused ? "Retomando…" : "Pausando…"}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 min-[30rem]:justify-end">
        <p className="whitespace-nowrap font-semibold text-value-md">
          <Money text={formatBrlAmount(rule.amount)} />
        </p>
        <div className="flex items-center gap-2 touch:gap-3">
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
    </article>
  );
}

interface RuleListProps {
  busyKey: string | null;
  onEdit: (rule: ExpenseRuleReadModel) => void;
  onRetry: () => void;
  onToggle: (rule: ExpenseRuleReadModel) => void;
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
        <ul className="divide-y">
          {visible.map((rule) => (
            <li key={rule.id}>
              <RuleCard
                busyKey={busyKey}
                onEdit={onEdit}
                onToggle={onToggle}
                rule={rule}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

interface RuleCommandsInput {
  onChanged: () => Promise<void>;
  organizationId: string;
  reload: () => Promise<void>;
  upsert: (rule: ExpenseRuleReadModel) => void;
}

function useRuleCommands({
  onChanged,
  organizationId,
  reload,
  upsert,
}: RuleCommandsInput) {
  const { busy, clearFeedback, feedback, run } = useCommandRunner();

  /** Anything but a plain failure may have changed what the list shows. */
  const settle = useCallback(
    async (outcome: CommandOutcome) => {
      if (outcome !== "failed") {
        await onChanged();
        await reload();
      }
      return outcome;
    },
    [onChanged, reload]
  );

  const save = useCallback(
    async (target: ExpenseRuleReadModel | null, input: RuleCreateInput) =>
      settle(
        await run(
          target ? `rule-save:${target.id}` : "rule-create",
          "rule-save",
          async () => {
            if (target) {
              const result = await orpcClient.expense.updateRule({
                amount: input.amount,
                categoryId: input.categoryId,
                description: input.description,
                endsOn: input.endsOn,
                expectedVersion: target.version,
                id: target.id,
                organizationId,
                payee: input.payee,
              });
              upsert(result.rule);
              return "Despesa recorrente atualizada. A mudança vale para as próximas ocorrências; as já lançadas não são alteradas.";
            }
            upsert(
              await orpcClient.expense.createRule({ ...input, organizationId })
            );
            return "Despesa recorrente criada. As ocorrências que já venceram foram lançadas como despesas comuns.";
          }
        )
      ),
    [organizationId, run, settle, upsert]
  );

  const toggle = useCallback(
    async (rule: ExpenseRuleReadModel) => {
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
            upsert(result.rule);
            return pausing
              ? "Despesa recorrente pausada. Nenhuma ocorrência nova será lançada até retomar; veja-a em “Pausadas”."
              : "Despesa recorrente retomada. Os períodos que passaram durante a pausa não são lançados.";
          }
        )
      );
    },
    [organizationId, run, settle, upsert]
  );

  return { busy, clearFeedback, feedback, save, toggle };
}

function RulesIntro() {
  return (
    <p className="text-muted-foreground text-support">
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
  organizationId,
  today,
}: ExpenseRulesPanelProps) {
  const { reload, state, upsert } = useExpenseRules(organizationId, enabled);
  const { busy, clearFeedback, feedback, save, toggle } = useRuleCommands({
    onChanged,
    organizationId,
    reload,
    upsert,
  });
  const [view, setView] = useState<RuleView>("active");
  const form = useFormDialog<ExpenseRuleReadModel, RuleDraft>({
    busy: busy !== null,
    onOpen: clearFeedback,
    originOf: ruleFormOrigin,
  });
  const { close: closeForm, editing, openForm } = form;
  const handleNew = useCallback(() => openForm("new"), [openForm]);
  const handleRetry = useCallback(() => {
    reload();
  }, [reload]);

  const handleSave = useCallback(
    async (input: RuleCreateInput) => {
      const outcome = await save(editing, input);
      if (outcome !== "failed") {
        closeForm();
      }
      return outcome === "ok";
    },
    [closeForm, editing, save]
  );
  const handleToggle = useCallback(
    async (rule: ExpenseRuleReadModel) => {
      const outcome = await toggle(rule);
      if (outcome !== "failed" && editing?.id === rule.id) {
        closeForm();
      }
    },
    [closeForm, editing?.id, toggle]
  );
  const isSaving =
    busy === "rule-create" || (busy?.startsWith("rule-save:") ?? false);

  return (
    <Block variant="plain">
      <RulesIntro />
      {/* while the form is open it covers this part of the screen: what the commands say is said inside it */}
      {form.open || !feedback ? null : (
        <ResultAlert tone={feedback.kind}>{feedback.text}</ResultAlert>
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
          className="h-auto min-h-ctl-md max-w-full whitespace-normal py-1 text-center"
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
      <Dialog disablePointerDismissal {...form.dialog}>
        <DialogContent finalFocus={form.finalFocus} layout="form">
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
        </DialogContent>
      </Dialog>
      <RuleList
        busyKey={busy}
        onEdit={openForm}
        onRetry={handleRetry}
        onToggle={handleToggle}
        rules={state.rules}
        state={state}
        view={view}
      />
    </Block>
  );
}
