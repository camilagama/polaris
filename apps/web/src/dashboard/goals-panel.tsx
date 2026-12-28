import type { GoalReadModel } from "@polaris/contracts";
import PlusIcon from "lucide-react/dist/esm/icons/plus";
import TargetIcon from "lucide-react/dist/esm/icons/target";
import { createPortal } from "react-dom";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Block } from "@/ui/block";
import { Button } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { RefreshButton } from "@/ui/refresh-button";
import { H2_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { ListNote, LoadError } from "../expenses/expense-fields";
import type { Feedback } from "../expenses/use-command-runner";
import { focusLater } from "../lib/focus";
import { keepForReturn, takeKept } from "../lib/kept-for-return";
import { LimitHelp, useLimitHelp } from "../subscription/limit-help";
import type { LimitHelpView } from "../subscription/limit-help-model";
import { ActiveGoalCard, SettledGoalCard } from "./goal-card";
import { GOAL_LIMIT_CANCEL_HINT, GOAL_LIMIT_REACHED } from "./goal-errors";
import { GoalCreateForm } from "./goal-form";
import {
  type GoalCreateInput,
  type GoalEditInput,
  groupGoals,
  readGoalsLink,
} from "./goal-model";
import type { GoalDraft } from "./goal-model";
import { type GoalOutcome, useGoalCommands } from "./use-goal-commands";
import type { GoalsState } from "./use-goals";
import { ResultAlert } from "@/ui/result-notice";

interface GoalsPanelProps {
  /** The title line's slot for "Atualizar metas" and "Nova meta": null while the Metas tab is not the open one. */
  actionsHost: HTMLElement | null;
  /** The read of the goals, owned by the screen so that the tab can say how many are in progress (AC-13, AC-15). */
  goals: { reload: () => Promise<boolean>; state: GoalsState };
  /** The store's current month (YYYY-MM): a new goal starts as that whole month. The tab does not follow the period of the Resultado (AC-15). */
  month: string;
  organizationId: string;
  /** The title's focus handlers for "Tentar novamente": the title is the screen's, so the screen owns the hook. */
  retryFocus?: RetryFocus | undefined;
  /** The organization's IANA time zone, for the dates of what happened. */
  timezone: string | null;
  /** The organization's today, YYYY-MM-DD. */
  today: string;
}

const returnKey = (organizationId: string) => `goals:${organizationId}`;

type RetryFocus = Pick<ComponentProps<typeof LoadError>, "onBlur" | "onFocus">;

interface GoalListProps {
  busyKey: string | null;
  onDismissFailure: () => void;
  feedback: Feedback | null;
  goals: readonly GoalReadModel[];
  onCancel: (goal: GoalReadModel) => Promise<GoalOutcome>;
  onRetry: () => void;
  retryFocus?: RetryFocus | undefined;
  /** What goes with a goal paused by the plan: the way to the Pro (corte 1.6). */
  pausedHelp: LimitHelpView | null;
  onSave: (goal: GoalReadModel, input: GoalEditInput) => Promise<GoalOutcome>;
  organizationId: string;
  state: GoalsState;
  timezone: string | null;
  today: string;
}

/** The label over a group of cards: the panel has no title of its own (the tab names it), so these are its `h2`. */
function GroupLabel({ children, id }: { children: string; id: string }) {
  return (
    <h2 className={cn("mt-1", H2_CLASS)} id={id}>
      {children}
    </h2>
  );
}

function GoalList({
  busyKey,
  onDismissFailure,
  feedback,
  goals,
  onCancel,
  onRetry,
  onSave,
  organizationId,
  pausedHelp,
  retryFocus,
  state,
  timezone,
  today,
}: GoalListProps) {
  const groups = useMemo(() => groupGoals(goals, timezone), [goals, timezone]);
  return (
    <div aria-busy={state.isLoading} className="grid gap-3">
      {state.error ? (
        <LoadError
          busy={state.isLoading}
          message={state.error}
          onBlur={retryFocus?.onBlur}
          onFocus={retryFocus?.onFocus}
          onRetry={onRetry}
        />
      ) : null}
      {state.isLoading && goals.length === 0 ? (
        <Block variant="plain">
          <ListNote loading>Carregando as metas…</ListNote>
        </Block>
      ) : null}
      {!state.isLoading && goals.length === 0 && state.error === null ? (
        <EmptyState
          afterRead
          icon={TargetIcon}
          support="Defina quanto quer vender num período e acompanhe aqui."
          title="Nenhuma meta ainda."
        />
      ) : null}
      {groups.active.length > 0 ? (
        <>
          <GroupLabel id="goals-active-heading">Em andamento</GroupLabel>
          <ul
            aria-labelledby="goals-active-heading"
            className="grid gap-3 md:grid-cols-2"
          >
            {groups.active.map((goal) => (
              <li key={goal.id}>
                <ActiveGoalCard
                  busyKey={busyKey}
                  feedback={feedback}
                  goal={goal}
                  onCancel={onCancel}
                  onDismissFailure={onDismissFailure}
                  onSave={onSave}
                  organizationId={organizationId}
                  pausedHelp={pausedHelp}
                  timezone={timezone}
                  today={today}
                />
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {groups.settled.length > 0 ? (
        <>
          <GroupLabel id="goals-settled-heading">Encerradas</GroupLabel>
          <ul
            aria-labelledby="goals-settled-heading"
            className="grid gap-3 md:grid-cols-2"
          >
            {groups.settled.map((goal) => (
              <li key={goal.id}>
                <SettledGoalCard
                  goal={goal}
                  organizationId={organizationId}
                  timezone={timezone}
                  today={today}
                />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Under the refusal of a new goal by the plan's limit: the way to free a place, when there is one, and to the Pro. */
function GoalLimitHelp({
  canCancel,
  help,
}: {
  canCancel: boolean;
  help: LimitHelpView | null;
}) {
  return (
    <>
      {canCancel ? (
        <span className="block">{GOAL_LIMIT_CANCEL_HINT}</span>
      ) : null}
      <LimitHelp help={help} />
    </>
  );
}

/** Goals of the organization: what to reach in a period, and how far along it is. Always open: hiding them saves nothing. */
export function GoalsPanel({
  actionsHost,
  goals: { reload, state },
  month,
  organizationId,
  retryFocus,
  timezone,
  today,
}: GoalsPanelProps) {
  const { busy, cancel, clearFeedback, create, feedback, update } =
    useGoalCommands(organizationId, reload);
  // the address the Início links to, read once: `?meta=nova` opens the form, the older `?meta=lista` goes to the goals
  const [link] = useState(() => readGoalsLink(window.location.search));
  // the form is a dialog: opened by the button, or by the address the Início links to
  const [creating, setCreating] = useState(link === "new");
  // the goal whose edit dialog shows the failure; the panel's own notice stays hidden only while that dialog exists
  const [failedEditId, setFailedEditId] = useState<string | null>(null);
  const editFailed =
    failedEditId !== null &&
    state.goals.some(
      (goal) => goal.id === failedEditId && goal.status === "active"
    );
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const regionRef = useRef<HTMLElement>(null);

  // what was typed when the form was closed by Esc or "Fechar", for the next opening; in memory only (and kept while
  // "Conhecer o Pro" opens the Assinatura with no load of the page, for "voltar")
  const [returned] = useState(
    () => takeKept<GoalDraft>(returnKey(organizationId)) ?? null
  );
  const draftStore = useRef<GoalDraft | null>(returned);
  useEffect(
    () => () => keepForReturn(returnKey(organizationId), draftStore.current),
    [organizationId]
  );
  // the plan's limit refused the new goal (L5 of the corte 1.6), or a goal is paused by the plan: the way to the Pro
  const { help: limitHelp, show: showLimitHelp } = useLimitHelp();
  const { help: pausedHelp, show: showPausedHelp } = useLimitHelp();
  const feedbackRef = useRef<HTMLDivElement>(null);
  const hasPaused = state.goals.some((goal) => goal.paused);
  useEffect(() => {
    if (hasPaused) {
      showPausedHelp("goals");
    }
  }, [hasPaused, showPausedHelp]);
  // a goal in progress or paused takes a place, and cancelling it frees the place (T-3)
  const canCancel = state.goals.some((goal) => goal.status === "active");
  // a list being read, or that could not be read, does not say whether a goal is in progress
  const readGoals =
    state.isLoading || state.error !== null ? undefined : state.goals;
  // in the form, and above the list once the form was closed (Esc, or "Conhecer o Pro" on its way)
  const limitExtra =
    feedback?.text === GOAL_LIMIT_REACHED ? (
      <GoalLimitHelp canCancel={canCancel} help={limitHelp} />
    ) : null;
  const handleDraftChange = useCallback((draft: GoalDraft | null) => {
    draftStore.current = draft;
  }, []);
  /** "Cancelar", a saved goal: the form closes and what was typed is thrown away. */
  const closeForm = useCallback(() => {
    draftStore.current = null;
    setCreating(false);
  }, []);
  /** Esc and "Fechar": the form closes and the draft stays. */
  const dismissForm = useCallback(() => setCreating(false), []);
  const handleNew = useCallback(() => {
    clearFeedback();
    setCreating(true);
  }, [clearFeedback]);
  // the focus goes back to what opened the form (the button in the title line, or the region when that line is not drawn)
  const finalFocus = useCallback(
    () => newButtonRef.current ?? regionRef.current ?? true,
    []
  );
  // before the dialog's own effects: on a phone the form opened by `?meta=nova` pushes its entry over this address, and
  // that entry and the one under it are the screen without the link, so the step back closes the form and stays
  useLayoutEffect(() => {
    if (link !== null) {
      // the link did its work: a reload or a step back is the screen as it is, not the form opening again
      const url = new URL(window.location.href);
      url.searchParams.delete("meta");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`
      );
    }
    if (link === "list") {
      focusLater(() => {
        regionRef.current?.scrollIntoView({ block: "start" });
        regionRef.current?.focus({ preventScroll: true });
      });
    }
  }, [link]);
  const handleRetry = useCallback(() => {
    reload();
  }, [reload]);
  const handleSave = useCallback(
    async (input: GoalCreateInput) => {
      const outcome = await create(input);
      if (outcome === "limit" || outcome === "failed") {
        // the form stays as typed and the notice takes the focus, which the disabled submit button lost while the
        // request ran; a refusal created nothing, but a write in doubt (no answer or a 5xx) may have been saved;
        // only the plan's limit adds the way to the Pro
        if (outcome === "limit") {
          showLimitHelp("goals");
        }
        focusLater(() => feedbackRef.current?.focus());
      } else {
        closeForm();
      }
      return outcome === "ok";
    },
    [closeForm, create, showLimitHelp]
  );
  const handleUpdate = useCallback(
    async (goal: GoalReadModel, input: GoalEditInput) => {
      const outcome = await update(goal, input);
      setFailedEditId(outcome === "failed" ? goal.id : null);
      return outcome;
    },
    [update]
  );
  const handleDismissFailure = useCallback(() => {
    setFailedEditId(null);
    clearFeedback();
  }, [clearFeedback]);
  // the dialog closes, and after a cancel that went through the card is gone: the focus goes to the region
  const handleCancel = useCallback(
    async (goal: GoalReadModel) => {
      const outcome = await cancel(goal);
      // the dialog closes with any answer, and what happened is said right under the note
      focusLater(() => regionRef.current?.focus());
      return outcome;
    },
    [cancel]
  );

  return (
    <section
      aria-label="Metas"
      className="focus-ring grid gap-3"
      ref={regionRef}
      tabIndex={-1}
    >
      {actionsHost
        ? createPortal(
            <>
              <RefreshButton
                aria-disabled={state.isLoading || undefined}
                busy={state.isLoading}
                // on a phone only the drawing changes sides: the DOM, and so the focus, keeps it first
                className="shrink-0 max-md:order-last"
                disabled={busy !== null}
                object="metas"
                onClick={state.isLoading ? undefined : handleRetry}
              />
              <Button
                className="flex-1 max-md:h-ctl-lg min-[47.5rem]:flex-none"
                disabled={busy !== null}
                onClick={handleNew}
                ref={newButtonRef}
                type="button"
              >
                <PlusIcon aria-hidden="true" data-icon="inline-start" />
                Nova meta
              </Button>
            </>,
            actionsHost
          )
        : null}
      <p className={cn(SUPPORT_CLASS, "text-pretty")}>
        Os números das metas também são estimativas.
      </p>
      {/* while the form is open, or the edit dialog after a failed save, it covers this part of the screen: what the commands say is said inside it */}
      {creating || editFailed || !feedback ? null : (
        <ResultAlert extra={limitExtra} tone={feedback.kind}>
          {feedback.text}
        </ResultAlert>
      )}
      <GoalCreateForm
        disabled={busy !== null}
        feedback={feedback?.kind === "error" ? feedback : null}
        feedbackExtra={limitExtra}
        feedbackRef={feedbackRef}
        finalFocus={finalFocus}
        keptDraft={draftStore.current ?? undefined}
        month={month}
        onCancel={closeForm}
        onDismiss={dismissForm}
        onDraftChange={handleDraftChange}
        onSave={handleSave}
        open={creating}
        readGoals={readGoals}
        saving={busy === "create"}
        today={today}
      />
      <GoalList
        busyKey={busy}
        feedback={feedback}
        goals={state.goals}
        onCancel={handleCancel}
        onDismissFailure={handleDismissFailure}
        onRetry={handleRetry}
        onSave={handleUpdate}
        organizationId={organizationId}
        pausedHelp={pausedHelp}
        retryFocus={retryFocus}
        state={state}
        timezone={timezone}
        today={today}
      />
    </section>
  );
}
