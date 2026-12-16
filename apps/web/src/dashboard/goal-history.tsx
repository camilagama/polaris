import { MoneyText } from "@/ui/hidden-values";
import type { GoalReadModel } from "@polaris/contracts";
import { Button } from "@/ui/button";
import { LineSkeleton } from "@/ui/skeleton";
import { LoadError } from "../expenses/expense-fields";
import { formatGoalDate, formatGoalValue, goalTitle } from "./goal-model";
import { useGoalHistory } from "./use-goal-history";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";

interface GoalHistoryProps {
  goal: GoalReadModel;
  organizationId: string;
  timezone: string | null;
}

/** The id of the body "Mudanças da meta" opens, for the button's `aria-controls`. */
function historyBodyId(goal: GoalReadModel): string {
  return `goal-history-${goal.id}`;
}

interface GoalHistoryToggleProps {
  goal: GoalReadModel;
  onToggle: () => void;
  open: boolean;
}

/** The "Mudanças da meta" button, one of the buttons of the card (its body comes after them). */
export function GoalHistoryToggle({
  goal,
  onToggle,
  open,
}: GoalHistoryToggleProps) {
  const label = open ? "Ocultar mudanças da meta" : "Mudanças da meta";
  return (
    <Button
      aria-controls={historyBodyId(goal)}
      aria-expanded={open}
      aria-label={`${label} ${goalTitle(goal)}`}
      onClick={onToggle}
      size="sm"
      type="button"
      variant="outline"
    >
      {label}
    </Button>
  );
}

function HistoryList({ goal, organizationId, timezone }: GoalHistoryProps) {
  const { load, state } = useGoalHistory(organizationId, goal.id, goal.version);
  const focus = useFocusTitleWhenGone<HTMLDivElement>(state.error !== null);
  return (
    // A named box for the focus to land on, not a form section: no fieldset (it would also switch the retry button off).
    // biome-ignore lint/a11y/useSemanticElements: see above
    <div
      aria-busy={state.isLoading}
      aria-label={`Mudanças da meta ${goalTitle(goal)}`}
      className="focus-ring grid gap-2 rounded-sm"
      ref={focus.title}
      role="group"
      tabIndex={-1}
    >
      {state.error ? (
        <LoadError
          busy={state.isLoading}
          message={state.error}
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={load}
        />
      ) : null}
      {state.isLoading && state.changes === null ? (
        <div role="status">
          <span className="sr-only">Carregando o histórico…</span>
          <LineSkeleton width="two-thirds" />
        </div>
      ) : null}
      {state.changes?.length === 0 ? (
        <p className={SUPPORT_CLASS}>O valor da meta nunca mudou.</p>
      ) : null}
      {state.changes && state.changes.length > 0 ? (
        <ul className="grid gap-1 text-support">
          {state.changes.map((change) => (
            <li key={`${change.changedAt}:${change.newTarget}`}>
              <MoneyText
                inline
                text={`de ${formatGoalValue(goal.kind, change.previousTarget)} para ${formatGoalValue(goal.kind, change.newTarget)}`}
              />{" "}
              em {formatGoalDate(change.changedAt, timezone)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** "Mudanças da meta": the changes of the target, read only when asked for. */
export function GoalHistoryBody({
  goal,
  open,
  organizationId,
  timezone,
}: GoalHistoryProps & { open: boolean }) {
  return (
    <div hidden={!open} id={historyBodyId(goal)}>
      {open ? (
        <HistoryList
          goal={goal}
          organizationId={organizationId}
          timezone={timezone}
        />
      ) : null}
    </div>
  );
}
