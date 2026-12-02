import { Figure } from "@/ui/figure";
import { MoneyText } from "@/ui/hidden-values";
import {
  MASKED_SPOKEN,
  maskMoney,
  useHiddenValues,
} from "../lib/hidden-values";
import type { GoalReadModel } from "@polaris/contracts";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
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
import { DropdownMenuItem } from "@/ui/dropdown-menu";
import { Progress, ProgressValue } from "@/ui/progress";
import { RowMenu } from "@/ui/row-menu";
import { focusLater } from "../lib/focus";
import { formatCalendarDate } from "../lib/format";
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
  goalPeriodText,
  goalProgressWidth,
  goalStatusLabel,
  goalTitle,
} from "./goal-model";
import { goalPace, goalPaceLine, goalPaceSpoken } from "./goal-pace";
import type { GoalOutcome } from "./use-goal-commands";

interface GoalCardProps {
  /** The command being sent (its key), or null; any of them locks the buttons. */
  busyKey: string | null;
  goal: GoalReadModel;
  onCancel: (goal: GoalReadModel) => Promise<GoalOutcome>;
  onSave: (goal: GoalReadModel, input: GoalEditInput) => Promise<GoalOutcome>;
  organizationId: string;
  /** What goes with a goal paused by the plan: the way to the Pro (corte 1.6). */
  pausedHelp?: LimitHelpView | null;
  timezone: string | null;
  /** The organization's today, YYYY-MM-DD. */
  today: string;
}

const MUTED = "text-muted-foreground text-support";

/** The buttons of a card: outline, so they read as buttons; with touch the 44 px areas of two lines need 12 px between them. */
const ACTIONS = "flex flex-wrap gap-2 touch:gap-3";

function GoalHeader({
  action = null,
  goal,
  today,
}: {
  /** The "…" menu at the card's corner. */
  action?: ReactNode;
  goal: GoalReadModel;
  today: string;
}) {
  const waiting = goal.status === "active" && goalNotStarted(goal, today);
  return (
    <div className="grid gap-0.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-section [overflow-wrap:anywhere]">
            {goalTitle(goal)}
          </h3>
          <Badge variant={goalBadgeVariant(goal.status, goal.paused)}>
            {goal.paused ? "Pausada pelo plano" : goalStatusLabel(goal.status)}
          </Badge>
        </div>
        {action}
      </div>
      <p className={MUTED}>
        {goal.name ? `${goalKindLabel(goal.kind)} ·\u00A0` : ""}
        {goalPeriodText(goal)}
        {waiting
          ? ` ·\u00A0começa em ${formatCalendarDate(goal.startsOn)}`
          : ""}
      </p>
    </div>
  );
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
        Alvo: <MoneyText inline text={targetText} />. Seu plano permite menos
        metas em andamento do que você tem, então esta meta está pausada: ela
        não é medida nem pode ser editada, mas continua aqui. Você pode
        cancelá-la, ou ela volta quando o plano permitir.
        <LimitHelp help={pausedHelp} />
      </p>
    );
  }
  if (progress === null) {
    return (
      <p className={MUTED}>
        Alvo: <MoneyText inline text={targetText} />. O progresso não está
        disponível agora; atualize as metas.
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
      <PaceLine {...goalPaceLine(pace)} />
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
        Alvo de{" "}
        <MoneyText amountClassName="font-medium" inline text={targetText} />
        <MoneyText
          amountClassName="font-medium"
          inline
          text={achieved ? ` atingido com ${achieved}` : " atingido"}
        />{" "}
        (conferido em {date}).
      </p>
    );
  }
  if (goal.status === "missed") {
    return (
      <p className="text-muted-foreground text-support">
        O período terminou sem atingir o alvo de{" "}
        <MoneyText amountClassName="font-medium" inline text={targetText} />
        <MoneyText
          amountClassName="font-medium"
          inline
          text={achieved ? `: o resultado foi ${achieved}` : ""}
        />
        . Encerrada em {date}.
      </p>
    );
  }
  return (
    <p className="text-muted-foreground text-support">
      Alvo de{" "}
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
    <Block className="bg-muted/30 shadow-none" variant="plain">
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

/** The "…" menu of the card, which the dialog of "Cancelar meta" gives the focus back to when it closes without cancelling. */
const goalMenuId = (goal: GoalReadModel) => `goal-menu-${goal.id}`;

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
  // after a confirmed cancel the screen moves the focus to the Metas region itself: the menu is only for backing out
  const confirmedRef = useRef<boolean>(false);
  useEffect(() => {
    if (open) {
      confirmedRef.current = false;
    }
  }, [open]);
  const handleFinalFocus = useCallback(
    () =>
      confirmedRef.current ? false : document.getElementById(goalMenuId(goal)),
    [goal]
  );
  const handleConfirm = useCallback(() => {
    confirmedRef.current = true;
    onConfirm();
  }, [onConfirm]);
  const handleBack = useCallback(() => {
    if (!busy) {
      onOpenChange(false);
    }
  }, [busy, onOpenChange]);
  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent finalFocus={handleFinalFocus} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Cancelar a meta {goalTitle(goal)}?</DialogTitle>
          <DialogDescription>
            Cancelar a meta a encerra: ela fica na lista só para leitura. Não dá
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
            onClick={busy ? undefined : handleConfirm}
            type="button"
            variant="destructive"
          >
            {thisBusy ? "Cancelando…" : "Confirmar cancelamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface ActiveActionsProps {
  busyKey: string | null;
  goal: GoalReadModel;
  historyOpen: boolean;
  mode: Mode;
  onEdit: () => void;
  onHistory: () => void;
}

/** Editar and Histórico do alvo, in outline: Cancelar meta is in the card's "…" menu. While the edit form is open, only the history stays. */
function ActiveActions({
  busyKey,
  goal,
  historyOpen,
  mode,
  onEdit,
  onHistory,
}: ActiveActionsProps) {
  const title = goalTitle(goal);
  const editing = mode === "edit";
  return (
    <div className={ACTIONS}>
      {goal.paused || editing ? null : (
        <Button
          aria-label={`Editar meta ${title}`}
          disabled={busyKey !== null}
          onClick={onEdit}
          size="sm"
          type="button"
          variant="outline"
        >
          Editar
        </Button>
      )}
      <GoalHistoryToggle goal={goal} onToggle={onHistory} open={historyOpen} />
    </div>
  );
}

interface CancelMenuProps {
  busyKey: string | null;
  goal: GoalReadModel;
  onAskCancel: () => void;
}

/** The action that cannot be undone, away from the ones that can: a "…" at the card's corner with "Cancelar meta", which asks again in a dialog. */
function CancelMenu({ busyKey, goal, onAskCancel }: CancelMenuProps) {
  return (
    <RowMenu
      disabled={busyKey !== null}
      label={`Mais ações para ${goalTitle(goal)}`}
      triggerProps={{ id: goalMenuId(goal) }}
    >
      <DropdownMenuItem
        aria-label={`Cancelar meta ${goalTitle(goal)}`}
        onClick={onAskCancel}
        variant="destructive"
      >
        Cancelar meta
      </DropdownMenuItem>
    </RowMenu>
  );
}

/** A goal in progress: its figures and bar, and the way to change its name and target or to cancel it. */
export function ActiveGoalCard({
  busyKey,
  goal,
  onCancel,
  onSave,
  organizationId,
  pausedHelp = null,
  timezone,
  today,
}: GoalCardProps) {
  const [mode, setMode] = useState<Mode>("idle");
  const [historyOpen, setHistoryOpen] = useState(false);

  const handleSave = useCallback(
    async (input: GoalEditInput) => {
      const outcome = await onSave(goal, input);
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
  const handleCloseEdit = useCallback(() => setMode("idle"), []);
  const handleHistory = useCallback(() => setHistoryOpen((open) => !open), []);

  return (
    <Block variant="plain">
      <GoalHeader
        action={
          mode === "edit" ? null : (
            <CancelMenu
              busyKey={busyKey}
              goal={goal}
              onAskCancel={handleAskCancel}
            />
          )
        }
        goal={goal}
        today={today}
      />
      <GoalProgress goal={goal} pausedHelp={pausedHelp} today={today} />
      {mode === "edit" ? (
        <GoalEditForm
          disabled={busyKey !== null}
          goal={goal}
          key={goal.version}
          onCancel={handleCloseEdit}
          onSave={handleSave}
          saving={busyKey === `update:${goal.id}`}
        />
      ) : null}
      <ActiveActions
        busyKey={busyKey}
        goal={goal}
        historyOpen={historyOpen}
        mode={mode}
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
