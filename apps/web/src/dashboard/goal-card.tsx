import { Figure } from "@/ui/figure";
import { MoneyText } from "@/ui/hidden-values";
import {
  MASKED_SPOKEN,
  maskMoney,
  useHiddenValues,
} from "../lib/hidden-values";
import type { GoalReadModel } from "@polaris/contracts";
import CheckIcon from "lucide-react/dist/esm/icons/check";
import { useCallback, useState } from "react";
import { Badge } from "@/ui/badge";
import { Block } from "@/ui/block";
import { Button } from "@/ui/button";
import { PaceLine } from "@/ui/pace-line";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { periodShort } from "../home/home-model";
import { Progress, ProgressValue } from "@/ui/progress";
import { focusLater } from "../lib/focus";
import { LimitHelp } from "../subscription/limit-help";
import type { LimitHelpView } from "../subscription/limit-help-model";
import { GoalEditForm } from "./goal-form";
import { GoalHistoryBody, GoalHistoryToggle } from "./goal-history";
import {
  formatGoalPercent,
  formatGoalValue,
  type GoalEditInput,
  goalBadgeVariant,
  goalFinalDate,
  goalKindLabel,
  goalNotStarted,
  goalProgressWidth,
  goalShortfallText,
  goalStatusLabel,
  goalTitle,
} from "./goal-model";
import {
  goalExpectedValue,
  goalPace,
  goalPaceLine,
  goalPaceSpoken,
} from "./goal-pace";
import type { Feedback } from "../expenses/use-command-runner";
import type { GoalOutcome } from "./use-goal-commands";

interface GoalCardProps {
  /** The command being sent (its key), or null; any of them locks the buttons. */
  busyKey: string | null;
  /** What the last command said when it failed: the edit dialog shows it, over the fields it keeps as typed. */
  feedback?: Feedback | null;
  goal: GoalReadModel;
  onCancel: (goal: GoalReadModel) => Promise<GoalOutcome>;
  /** The edit dialog was closed after a failed save: what the failure said is no longer news. */
  onDismissFailure?: () => void;
  onSave: (goal: GoalReadModel, input: GoalEditInput) => Promise<GoalOutcome>;
  organizationId: string;
  /** What goes with a goal paused by the plan: the way to the Pro (corte 1.6). */
  pausedHelp?: LimitHelpView | null;
  timezone: string | null;
  /** The organization's today, YYYY-MM-DD. */
  today: string;
}

const MUTED = "text-muted-foreground text-support";

/**
 * The text actions of a card: bled out to the card's padding so the words align with the title. With touch they are
 * 32 px with a 44 px area, so two lines need 12 px between them for the areas not to meet; with a mouse there is no
 * such area and the gap stays 16 px.
 */
const ACTIONS = "-mx-2 -mb-1 flex flex-wrap gap-x-1 gap-y-4 touch:gap-y-3";

function GoalHeader({ goal, today }: { goal: GoalReadModel; today: string }) {
  // the group of the list already says "Em andamento": only a pause or an end is worth a badge
  const badged = goal.paused || goal.status !== "active";
  return (
    <div className="grid gap-0.5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-section">{goalTitle(goal)}</h3>
        {badged ? (
          <Badge variant={goalBadgeVariant(goal.status, goal.paused)}>
            {goal.status === "completed" && !goal.paused ? (
              <CheckIcon aria-hidden="true" data-icon="inline-start" />
            ) : null}
            {goal.paused ? "Pausada pelo plano" : goalStatusLabel(goal.status)}
          </Badge>
        ) : null}
      </div>
      <p className={MUTED}>
        {goal.name ? `${goalKindLabel(goal.kind)} ·\u00A0` : ""}
        {periodShort(goal.startsOn, goal.endsOn, today.slice(0, 4))}
      </p>
    </div>
  );
}

/** What a count of sales is called after its number ("1 venda", "15 vendas"); nothing for money. */
function countUnit(goal: GoalReadModel, written: string): string {
  if (goal.kind !== "sale_count") {
    return "";
  }
  return written === "1" ? " venda" : " vendas";
}

/** The line under the bar: the pace and where the goal should be today, or that the period has not begun. */
function paceLineOf(
  goal: GoalReadModel,
  pace: ReturnType<typeof goalPace>,
  today: string
) {
  if (!pace) {
    const waiting = goal.status === "active" && goalNotStarted(goal, today);
    return {
      detail: null,
      label: waiting
        ? `Ainda não começou ·\u00A0começa em ${periodShort(goal.startsOn, goal.startsOn, today.slice(0, 4))}`
        : null,
      state: null,
    };
  }
  const expected = formatGoalValue(goal.kind, goalExpectedValue(goal, pace));
  const unit = countUnit(goal, expected);
  return {
    ...goalPaceLine(pace),
    detail: <MoneyText text={`deveria estar em ${expected}${unit} hoje`} />,
  };
}

/** The target as the progress reads it: a count says what it counts. */
function progressTargetText(goal: GoalReadModel): string {
  const text = formatGoalValue(goal.kind, goal.target);
  if (goal.kind !== "sale_count") {
    return text;
  }
  return goal.target === "1" ? `${text} venda` : `${text} vendas`;
}

function GoalProgress({
  goal,
  pausedHelp = null,
  today,
}: {
  goal: GoalReadModel;
  pausedHelp?: LimitHelpView | null;
  today: string;
}) {
  const { progress } = goal;
  const [hidden] = useHiddenValues();
  const targetText = progressTargetText(goal);
  if (goal.paused) {
    return (
      <p className={MUTED}>
        Valor da meta: <MoneyText inline text={targetText} />. Seu plano permite
        menos metas em andamento do que você tem, então esta meta está pausada:
        ela não é medida nem pode ser editada, mas continua aqui. Você pode
        cancelá-la, ou ela volta quando o plano permitir.
        <LimitHelp help={pausedHelp} />
      </p>
    );
  }
  if (progress === null) {
    return (
      <p className={MUTED}>
        Valor da meta: <MoneyText inline text={targetText} />. O progresso não
        está disponível agora; atualize as metas.
      </p>
    );
  }
  const width = goalProgressWidth(progress.percent);
  const spoken = (text: string) =>
    hidden ? maskMoney(text, MASKED_SPOKEN) : text;
  const valueText = formatGoalValue(goal.kind, progress.value);
  const percentText = formatGoalPercent(progress.percent);
  const pace = goalPace(goal, today);
  return (
    <div className="grid gap-1.5">
      <Progress
        aria-label={`Progresso de ${goalTitle(goal)}`}
        aria-valuetext={spoken(
          `${valueText} de ${targetText}, ${percentText}${pace ? `. ${goalPaceSpoken(pace)}` : ""}`
        )}
        {...(pace ? { marker: pace.position } : {})}
        value={width}
      >
        <span className="font-medium text-sm">
          <Figure className="font-semibold">
            <MoneyText text={valueText} />
          </Figure>{" "}
          <span className="font-normal text-muted-foreground">
            de{" "}
            <Figure>
              <MoneyText text={targetText} />
            </Figure>
          </span>
        </span>
        <ProgressValue className="font-medium text-foreground">
          {() => <Figure>{percentText}</Figure>}
        </ProgressValue>
      </Progress>
      <PaceLine {...paceLineOf(goal, pace, today)} />
    </div>
  );
}

function SettledResult({
  goal,
  timezone,
}: {
  goal: GoalReadModel;
  timezone: string | null;
}) {
  const date = goalFinalDate(goal, timezone);
  const targetText = progressTargetText(goal);
  const achieved =
    goal.achievedValue === null
      ? null
      : formatGoalValue(goal.kind, goal.achievedValue);
  if (goal.status === "completed") {
    return (
      <p className="text-muted-foreground text-support">
        {achieved ? (
          <>
            Meta batida:{" "}
            <MoneyText amountClassName="font-medium" inline text={achieved} />{" "}
            de{" "}
            <MoneyText amountClassName="font-medium" inline text={targetText} />
            .
          </>
        ) : (
          "Meta batida."
        )}
      </p>
    );
  }
  if (goal.status === "missed") {
    return (
      <p className="text-muted-foreground text-support">
        {achieved ? (
          <>
            Faltou:{" "}
            <MoneyText
              amountClassName="font-medium"
              inline
              text={goalShortfallText(goal)}
            />{" "}
            de{" "}
            <MoneyText amountClassName="font-medium" inline text={targetText} />
            .
          </>
        ) : (
          "Meta não atingida."
        )}{" "}
        Acabou em {date}.
      </p>
    );
  }
  return (
    <p className="text-muted-foreground text-support">
      Valor da meta:{" "}
      <MoneyText amountClassName="font-medium" inline text={targetText} />.
      Cancelada em {date}.
    </p>
  );
}

/** A goal that is over (completed, missed or cancelled): read only, on a flat tinted card. */
export function SettledGoalCard({
  goal,
  organizationId,
  timezone,
  today,
}: Pick<GoalCardProps, "goal" | "organizationId" | "timezone" | "today">) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const handleHistory = useCallback(() => setHistoryOpen((open) => !open), []);
  return (
    <Block className="h-full bg-muted/30 shadow-none" variant="plain">
      <GoalHeader goal={goal} today={today} />
      <SettledResult goal={goal} timezone={timezone} />
      <div className={ACTIONS}>
        <GoalHistoryToggle
          goal={goal}
          onToggle={handleHistory}
          open={historyOpen}
        />
      </div>
      <GoalHistoryBody
        goal={goal}
        open={historyOpen}
        organizationId={organizationId}
        timezone={timezone}
      />
    </Block>
  );
}

type Mode = "cancel" | "edit" | "idle";

interface CancelDialogProps {
  busyKey: string | null;
  goal: GoalReadModel;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

/** Cancelling is final, so it takes a second step: a dialog that says what happens before the button that does it. */
function CancelDialog({
  busyKey,
  goal,
  onConfirm,
  onOpenChange,
  open,
}: CancelDialogProps) {
  const busy = busyKey !== null;
  const thisBusy = busyKey === `cancel:${goal.id}`;
  const handleOpenChange = useCallback(
    (next: boolean) => {
      // no way out while the command is on its way: the answer decides what the screen shows
      if (!thisBusy) {
        onOpenChange(next);
      }
    },
    [onOpenChange, thisBusy]
  );
  const handleBack = useCallback(() => {
    if (!busy) {
      onOpenChange(false);
    }
  }, [busy, onOpenChange]);
  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Cancelar a meta {goalTitle(goal)}?</DialogTitle>
          <DialogDescription>
            A meta sai de andamento e fica na lista, sem poder mudar. Não dá
            para desfazer.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            aria-disabled={busy || undefined}
            onClick={handleBack}
            type="button"
            variant="outline"
          >
            Manter meta
          </Button>
          <Button
            aria-disabled={busy || undefined}
            onClick={busy ? undefined : onConfirm}
            type="button"
            variant="destructive"
          >
            {thisBusy ? "Cancelando…" : "Cancelar meta"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const editButtonId = (goal: GoalReadModel) => `goal-edit-button-${goal.id}`;

const CANCEL_TEXT = "text-destructive hover:bg-destructive/10";

interface ActiveActionsProps {
  busyKey: string | null;
  goal: GoalReadModel;
  historyOpen: boolean;
  onAskCancel: () => void;
  onEdit: () => void;
  onHistory: () => void;
}

/** Editar, Mudanças da meta and Cancelar meta: text buttons. Editar opens the same dialog as "Nova meta". */
function ActiveActions({
  busyKey,
  goal,
  historyOpen,
  onAskCancel,
  onEdit,
  onHistory,
}: ActiveActionsProps) {
  const title = goalTitle(goal);
  return (
    <div className={ACTIONS}>
      {goal.paused ? null : (
        <Button
          aria-label={`Editar meta ${title}`}
          disabled={busyKey !== null}
          id={editButtonId(goal)}
          onClick={onEdit}
          size="sm"
          type="button"
          variant="ghost"
        >
          Editar
        </Button>
      )}
      <GoalHistoryToggle goal={goal} onToggle={onHistory} open={historyOpen} />
      <Button
        aria-label={`Cancelar meta ${title}`}
        className={CANCEL_TEXT}
        disabled={busyKey !== null}
        onClick={onAskCancel}
        size="sm"
        type="button"
        variant="ghost"
      >
        Cancelar meta
      </Button>
    </div>
  );
}

/** A goal in progress: its figures and bar, and the way to change its name and target or to cancel it. */
export function ActiveGoalCard({
  busyKey,
  feedback = null,
  goal,
  onCancel,
  onDismissFailure,
  onSave,
  organizationId,
  pausedHelp = null,
  timezone,
  today,
}: GoalCardProps) {
  const [mode, setMode] = useState<Mode>("idle");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const handleSave = useCallback(
    async (input: GoalEditInput) => {
      const outcome = await onSave(goal, input);
      // any failure but a conflict or the plan's limit (the list is not read again) leaves the dialog open with what was
      // typed, and says it inside; a conflict closes it, since the list is read again and the goal may have changed
      setSaveFailed(outcome === "failed");
      if (outcome !== "failed") {
        setMode("idle");
      }
      return outcome === "ok";
    },
    [goal, onSave]
  );
  // whatever the answer, the dialog closes: what happened is said above the list, where the dialog would hide it
  const handleCancelConfirm = useCallback(async () => {
    await onCancel(goal);
    setMode("idle");
  }, [goal, onCancel]);
  const handleEdit = useCallback(() => {
    setSaveFailed(false);
    setMode("edit");
    focusLater(() =>
      document.getElementById(`goal-edit-${goal.id}-target`)?.focus()
    );
  }, [goal.id]);
  const handleAskCancel = useCallback(() => setMode("cancel"), []);
  const handleDialog = useCallback(
    (open: boolean) => setMode(open ? "cancel" : "idle"),
    []
  );
  const closeEdit = useCallback(() => {
    setMode("idle");
    if (saveFailed) {
      setSaveFailed(false);
      onDismissFailure?.();
    }
  }, [onDismissFailure, saveFailed]);
  // a save on its way keeps the dialog open: the answer decides what the screen shows
  const handleEditDialog = useCallback(
    (open: boolean) => {
      if (!(open || busyKey === `update:${goal.id}`)) {
        closeEdit();
      }
    },
    [busyKey, closeEdit, goal.id]
  );
  const editFinalFocus = useCallback(
    () => document.getElementById(editButtonId(goal)) ?? true,
    [goal]
  );
  const handleHistory = useCallback(() => setHistoryOpen((open) => !open), []);

  return (
    <Block variant="plain">
      <GoalHeader goal={goal} today={today} />
      <GoalProgress goal={goal} pausedHelp={pausedHelp} today={today} />
      <Dialog
        disablePointerDismissal
        onOpenChange={handleEditDialog}
        open={mode === "edit"}
      >
        <DialogContent finalFocus={editFinalFocus} layout="form">
          <GoalEditForm
            disabled={busyKey !== null}
            feedback={
              saveFailed && feedback?.kind === "error" ? feedback : null
            }
            goal={goal}
            header={
              <DialogHeader>
                <DialogTitle>Editar a meta {goalTitle(goal)}</DialogTitle>
                <DialogDescription>
                  O que a meta mede e o período não mudam.
                </DialogDescription>
              </DialogHeader>
            }
            key={goal.version}
            onCancel={closeEdit}
            onSave={handleSave}
            saving={busyKey === `update:${goal.id}`}
          />
        </DialogContent>
      </Dialog>
      <ActiveActions
        busyKey={busyKey}
        goal={goal}
        historyOpen={historyOpen}
        onAskCancel={handleAskCancel}
        onEdit={handleEdit}
        onHistory={handleHistory}
      />
      <GoalHistoryBody
        goal={goal}
        open={historyOpen}
        organizationId={organizationId}
        timezone={timezone}
      />
      <CancelDialog
        busyKey={busyKey}
        goal={goal}
        onConfirm={handleCancelConfirm}
        onOpenChange={handleDialog}
        open={mode === "cancel"}
      />
    </Block>
  );
}
