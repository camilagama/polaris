import { MoneyText } from "@/ui/hidden-values";
import {
  MASKED_SPOKEN,
  maskMoney,
  useHiddenValues,
} from "../lib/hidden-values";
import type { GoalReadModel } from "@polaris/contracts";
import CheckIcon from "lucide-react/dist/esm/icons/check";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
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
import {
  ConnectionRequiredDialogNotice,
  connectionControlProps,
  connectionDialogReasonId,
} from "../app-shell/connection-required-notice";
import { periodShort } from "../home/home-model";
import { Progress, ProgressValue } from "@/ui/progress";
import { RowMenu } from "@/ui/row-menu";
import { useConnectionOnline } from "../lib/browser-connection";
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
import { SUPPORT_CLASS } from "@/ui/title-class";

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
  // the group of the list already says "Em andamento": only a pause or an end is worth a badge
  const badged = goal.paused || goal.status !== "active";
  return (
    <div className="grid gap-0.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="text-section [overflow-wrap:anywhere]">
            {goalTitle(goal)}
          </h3>
          {badged ? (
            <Badge variant={goalBadgeVariant(goal.status, goal.paused)}>
              {goal.status === "completed" && !goal.paused ? (
                <CheckIcon aria-hidden="true" data-icon="inline-start" />
              ) : null}
              {goal.paused
                ? "Pausada pelo plano"
                : goalStatusLabel(goal.status)}
            </Badge>
          ) : null}
        </div>
        {/* pulls the button up by half of what it is taller than the title's line (`--text-section--line-height`), so its center is the first line's */}
        {action ? (
          <div className="-mt-[calc((var(--spacing-ctl-md)-var(--text-section--line-height))/2)] shrink-0">
            {action}
          </div>
        ) : null}
      </div>
      <p className={SUPPORT_CLASS}>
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

/**
 * The line under the bar: the pace and where the goal should be today, or that the period has not begun. The sentence
 * "deveria estar em … hoje" is one block (`inline-block max-w-full`): on a narrow card it wraps before the whole
 * sentence, never between its words, which would leave "hoje" alone on the last line. It still wraps inside, instead
 * of spilling out of the card, when the text is enlarged past the card's width; the no-break space before "hoje" keeps
 * it from standing alone there too. The text read is the same.
 */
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
    detail: (
      <span className="inline-block max-w-full">
        <MoneyText
          inline
          text={`deveria estar em ${expected}${unit}\u00a0hoje`}
        />
      </span>
    ),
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
      <p className={SUPPORT_CLASS}>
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
      <p className={SUPPORT_CLASS}>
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
          <MoneyText amountClassName="font-semibold" inline text={valueText} />{" "}
          <span className="font-normal text-muted-foreground">
            de <MoneyText inline text={targetText} />
          </span>
        </span>
        <ProgressValue className="font-medium text-foreground">
          {() => percentText}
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
  const targetText = progressTargetText(goal);
  const achieved =
    goal.achievedValue === null
      ? null
      : formatGoalValue(goal.kind, goal.achievedValue);
  if (goal.status === "completed") {
    return (
      <p className={SUPPORT_CLASS}>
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
      <p className={SUPPORT_CLASS}>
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
        {/* the period's own end, a store calendar day: `settledAt` is only when the goals were next read */}
        <span className="whitespace-nowrap">
          Acabou em {formatCalendarDate(goal.endsOn)}.
        </span>
      </p>
    );
  }
  return (
    <p className={SUPPORT_CLASS}>
      Valor da meta:{" "}
      <MoneyText amountClassName="font-medium" inline text={targetText} />.{" "}
      <span className="whitespace-nowrap">
        Cancelada em {goalFinalDate(goal, timezone)}.
      </span>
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
    <Block className="h-full bg-muted/30 shadow-none" compact variant="plain">
      <GoalHeader goal={goal} today={today} />
      <SettledResult goal={goal} timezone={timezone} />
      <div className={cn(ACTIONS, "mt-auto")}>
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
  const online = useConnectionOnline();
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
            A meta sai de andamento e fica na lista, sem poder mudar. Não dá
            para desfazer.
          </DialogDescription>
        </DialogHeader>
        {online ? null : (
          // the notice brings the padding of a form dialog, and this small one already pads and spaces its content
          <div className="-mx-4 -mb-3">
            <ConnectionRequiredDialogNotice online={online}>
              Cancelar a meta precisa de conexão.
            </ConnectionRequiredDialogNotice>
          </div>
        )}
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
            {...connectionControlProps(online, connectionDialogReasonId)}
            onClick={busy || !online ? undefined : handleConfirm}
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

interface ActiveActionsProps {
  busyKey: string | null;
  goal: GoalReadModel;
  historyOpen: boolean;
  onEdit: () => void;
  onHistory: () => void;
}

/** Editar and Mudanças da meta, in outline: Cancelar meta is in the card's "…" menu. Editar opens the same dialog as "Nova meta". */
function ActiveActions({
  busyKey,
  goal,
  historyOpen,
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
  // the version the form was keyed by when the save began: the read that follows a save in doubt may bring another
  // version, and a new key would drop what was typed
  const [heldVersion, setHeldVersion] = useState<number | null>(null);

  const handleSave = useCallback(
    async (input: GoalEditInput) => {
      setHeldVersion((held) => held ?? goal.version);
      const outcome = await onSave(goal, input);
      if (outcome !== "failed") {
        setHeldVersion(null);
      }
      // any failure but a conflict or the plan's limit leaves the dialog open with what was typed, and says it inside,
      // even when the list was read again because the write was in doubt; a conflict closes it, since the goal may
      // have changed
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
    setHeldVersion(null);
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
    setHeldVersion(null);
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
      <GoalHeader
        action={
          <CancelMenu
            busyKey={busyKey}
            goal={goal}
            onAskCancel={handleAskCancel}
          />
        }
        goal={goal}
        today={today}
      />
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
            key={heldVersion ?? goal.version}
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
