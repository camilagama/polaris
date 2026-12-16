import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import CircleCheckIcon from "lucide-react/dist/esm/icons/circle-check";
import CloudOffIcon from "lucide-react/dist/esm/icons/cloud-off";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { type ComponentProps, type ReactNode, type Ref, useId } from "react";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "./alert";
import { Button } from "./button";
import { RetryButton } from "./retry-button";

type ResultTone = "error" | "offline" | "success" | "warning";

interface ResultLinkAction {
  /** Reachable but off (`aria-disabled`), reading `reasonId`: no connection or a command running. */
  disabled?: boolean | undefined;
  label: string;
  onClick: () => void;
  reasonId?: string | undefined;
}

const TONE_VARIANT = {
  error: "destructive",
  offline: "warning",
  success: "success",
  warning: "warning",
} as const;

const TONE_ICON = {
  error: CircleAlertIcon,
  offline: CloudOffIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
} as const;

/** What the person typed rides in the sentence: it breaks at any point, so a long name never widens the notice. */
const WRAP_CLASS = "min-w-0 [overflow-wrap:anywhere]";
const BESIDE_CLASS = "flex flex-wrap items-center gap-x-3 gap-y-1";
const STACKED_CLASS = "grid justify-items-start gap-2";

function ResultLink({ disabled, label, onClick, reasonId }: ResultLinkAction) {
  return (
    <Button
      aria-describedby={disabled ? reasonId : undefined}
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
      size="sm"
      type="button"
      variant="link"
    >
      {label}
    </Button>
  );
}

interface ResultAlertProps {
  /** `false` inside a region that is already announced (`StatePanel role="alert"`): no second alert. */
  announce?: boolean | undefined;
  /** A link beside the sentence ("Cadastrar outro"); it goes down a line when it does not fit. */
  action?: { label: string; onClick: () => void } | undefined;
  /** The sentence. */
  children: ReactNode;
  /** The `id` of the element that holds only the sentence, for a region that takes its name from it: the description when nothing else is in it, a `span` around the sentence otherwise. */
  sentenceId?: string | undefined;
  /** Classes for the alert itself (an entry animation); the focus ring comes with `ref`. */
  className?: string | undefined;
  /** What follows the sentence (the way to the Pro after a plan's limit). */
  extra?: ReactNode;
  /** The `id` of the alert, for a control that points at it with `aria-describedby`; no attribute without it. */
  id?: string | undefined;
  /** The button "Desfazer", a link beside the sentence; none without it. */
  onUndo?: (() => void) | undefined;
  /** The alert takes the focus itself (`tabIndex` `-1`), when no region around it does. */
  ref?: Ref<HTMLDivElement> | undefined;
  /** A button on its own line under the sentence ("Tentar novamente", "Fechar e conferir"). */
  stacked?: ReactNode;
  /** A title line between the icon and the sentence ("Sem conexão."); none without it. */
  title?: string | undefined;
  tone: ResultTone;
  /** No connection or a command running: "Desfazer" stays reachable and reads why it is off. */
  undoDisabled?: boolean | undefined;
  undoReasonId?: string | undefined;
}

/**
 * One result of an action, as one alert: a success (`status`), an error (`alert`), a doubt (`status`) or the lack of a
 * connection (`status`, the warning with the cloud, as `DESIGN.md` asks of every notice about the connection). The sentence
 * breaks at any point; "Desfazer" is a link beside it that goes down a line when it does not fit, kept reachable (not
 * `disabled`) while it cannot run. Every screen that says what an action did draws it with this piece.
 */
export function ResultAlert({
  action,
  announce,
  children,
  className,
  extra,
  id,
  onUndo,
  ref,
  sentenceId,
  stacked,
  title,
  tone,
  undoDisabled,
  undoReasonId,
}: ResultAlertProps) {
  const Icon = TONE_ICON[tone];
  const beside = Boolean(action || onUndo);
  const sentenceAlone = !(beside || extra || stacked);
  let layout = "";
  if (stacked) {
    layout = ` ${STACKED_CLASS}`;
  } else if (beside) {
    layout = ` ${BESIDE_CLASS}`;
  }
  return (
    <Alert
      announce={announce}
      className={cn(ref && "focus-ring", className)}
      id={id}
      ref={ref}
      tabIndex={ref ? -1 : undefined}
      variant={TONE_VARIANT[tone]}
    >
      <Icon aria-hidden="true" />
      {title ? <AlertTitle>{title}</AlertTitle> : null}
      <AlertDescription
        className={`${WRAP_CLASS}${layout}`}
        id={sentenceAlone ? sentenceId : undefined}
      >
        {sentenceId && !sentenceAlone ? (
          <span id={sentenceId}>{children}</span>
        ) : (
          children
        )}
        {extra}
        {action ? (
          <ResultLink label={action.label} onClick={action.onClick} />
        ) : null}
        {onUndo ? (
          <ResultLink
            disabled={undoDisabled}
            label="Desfazer"
            onClick={onUndo}
            reasonId={undoReasonId}
          />
        ) : null}
        {stacked}
      </AlertDescription>
    </Alert>
  );
}

interface ResultNoticeProps {
  /** Extra classes of the region, such as the width of the frame the message talks about. */
  className?: string | undefined;
  error?: string | null | undefined;
  errorExtra?: ReactNode;
  /** The success sentence, with the links that may go with it. */
  notice?: string | null | undefined;
  noticeAction?: { label: string; onClick: () => void } | undefined;
  /** The focus events of that button, for a screen that sends the focus to its title when the button leaves. */
  onRetryBlur?: ComponentProps<typeof RetryButton>["onBlur"];
  /** The error has its own "Tentar novamente" (a read that failed). */
  onRetryError?: (() => void) | undefined;
  onRetryFocus?: ComponentProps<typeof RetryButton>["onFocus"];
  onUndo?: (() => void) | undefined;
  /** The focus goes here when an action ends, so a person far down the page reads the result. */
  regionRef: Ref<HTMLDivElement>;
  /** The answer of a change the connection cut: not an error, not a success. */
  uncertain?: string | null | undefined;
  /** The button of the doubt ("Fechar e conferir"), under its sentence. */
  uncertainAction?: { label: string; onClick: () => void } | undefined;
  undoDisabled?: boolean | undefined;
  undoReasonId?: string | undefined;
  /** Something the person can still fix before going on (a name already on the list). */
  warning?: string | null | undefined;
}

/**
 * What the last action did, at the top of a screen or a dialog: the region that takes the focus (`focus-ring`, the
 * radius of the alert) with the alerts it holds, error first and success last. The region is a `group` named by the
 * sentences it shows, so the screen reader says the result when the focus lands. Nothing is drawn, not even a gap,
 * without a message.
 */
export function ResultNotice({
  className,
  error,
  errorExtra,
  notice,
  noticeAction,
  onRetryBlur,
  onRetryError,
  onRetryFocus,
  onUndo,
  regionRef,
  uncertain,
  uncertainAction,
  undoDisabled,
  undoReasonId,
  warning,
}: ResultNoticeProps) {
  const baseId = useId();
  if (!(error || notice || uncertain || warning)) {
    return null;
  }
  const errorId = `${baseId}-error`;
  const uncertainId = `${baseId}-uncertain`;
  const warningId = `${baseId}-warning`;
  const noticeId = `${baseId}-notice`;
  const labelledBy = [
    error ? errorId : null,
    uncertain ? uncertainId : null,
    warning ? warningId : null,
    notice ? noticeId : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    // A named region for the focus to land on, not a form section: no fieldset (it would also switch its controls off).
    // biome-ignore lint/a11y/useSemanticElements: see above
    <div
      aria-labelledby={labelledBy}
      className={cn("focus-ring grid gap-2 rounded-lg", className)}
      ref={regionRef}
      role="group"
      tabIndex={-1}
    >
      {error ? (
        <ResultAlert
          extra={errorExtra}
          sentenceId={errorId}
          stacked={
            onRetryError ? (
              <RetryButton
                onBlur={onRetryBlur}
                onClick={onRetryError}
                onFocus={onRetryFocus}
              />
            ) : undefined
          }
          tone="error"
        >
          {onRetryError ? withoutRetryAsk(error) : error}
        </ResultAlert>
      ) : null}
      {uncertain ? (
        <ResultAlert
          sentenceId={uncertainId}
          stacked={
            uncertainAction ? (
              <Button
                onClick={uncertainAction.onClick}
                size="sm"
                type="button"
                variant="outline"
              >
                {uncertainAction.label}
              </Button>
            ) : undefined
          }
          tone="warning"
        >
          {uncertain}
        </ResultAlert>
      ) : null}
      {warning ? (
        <ResultAlert sentenceId={warningId} tone="warning">
          {warning}
        </ResultAlert>
      ) : null}
      {notice ? (
        <ResultAlert
          action={noticeAction}
          onUndo={onUndo}
          sentenceId={noticeId}
          tone="success"
          undoDisabled={undoDisabled}
          undoReasonId={undoReasonId}
        >
          {notice}
        </ResultAlert>
      ) : null}
    </div>
  );
}
