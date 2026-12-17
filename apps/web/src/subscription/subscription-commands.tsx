import type { BillingPlanView } from "@polaris/contracts";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import ExternalLinkIcon from "lucide-react/dist/esm/icons/external-link";
import {
  type ChangeEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { focusIsLost, focusLater } from "@/lib/focus";
import { useFocusTitleWhenGone } from "@/lib/use-focus-title-when-gone";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button, WRAPPING_LABEL_CLASS } from "@/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { InsetBlock } from "@/ui/inset-block";
import { OptionalMark } from "@/ui/optional-mark";
import { Textarea } from "@/ui/textarea";
import { TextLink } from "@/ui/text-link";
import { H2_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { orpcClient } from "../lib/orpc";
import {
  canCancelRenewal,
  cancelDialogText,
  cancelledGraceText,
  cancelHint,
  cancelledText,
  commandRefusal,
  FREE_CHANGES,
  keptText,
  type OwnerCommand,
  overdueText,
  REASON_HINT,
  REASON_LIMIT_TEXT,
  REASON_MAX,
  reasonOf,
  refundDialogText,
  refundHint,
  refundRequestedText,
  safeOverduePaymentUrl,
  supportRefundText,
  unsafeOverdueRefusal,
} from "./subscription-commands-model";
import type { Refusal } from "./subscription-model";
import { WRAPS } from "./subscription-parts";

/**
 * The owner's commands on the Assinatura (corte assinatura-e-cancelar, C and D, AC-42 to AC-44):
 * cancel the renewal, the refund of the right of withdrawal (by the app with the card, by support with Pix) and
 * paying the charge that failed. Each gesture has its request ID, kept while it is repeated and new for a new gesture
 * (ADR 0104, decision 3); the button waits off while the command is on its way.
 */

export type CommandDialog = "cancel" | "refund";

/**
 * What the last command did, said until the screen is left: the renewal cancelled, or the refund the provider took
 * (its confirmation comes by webhook); a refund not done is said by the plan's own notice (AS-42).
 */
export type CommandOutcome =
  | { kind: "cancelled"; text: string }
  | { amount: string; kind: "refund_requested" }
  | { kind: "refund_pending" };

/** The refund the provider took and whose fact has not come yet: the plan still reads it as not done. */
export function awaitsRefundFact(
  outcome: CommandOutcome | null,
  plan: BillingPlanView | null
): boolean {
  return outcome?.kind === "refund_requested" && plan?.refundPending === true;
}

const newRequestId = () => crypto.randomUUID();

/** One command of the owner: its pending flag, its refusal and the request ID of the gesture under way. */
function useOwnerCommand<T>(
  command: OwnerCommand,
  run: (requestId: string) => Promise<T>
) {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const requestId = useRef<string | null>(null);
  const inFlight = useRef<boolean>(false);
  /** A new gesture: the next call gets a new request ID. */
  const reset = useCallback(() => {
    requestId.current = null;
    setRefusal(null);
  }, []);
  /** An answer the screen will not use: said as a refusal, and the next try is a new gesture. */
  const refuse = useCallback((next: Refusal) => {
    requestId.current = null;
    setRefusal(next);
  }, []);
  const send = useCallback(async (): Promise<T | null> => {
    if (inFlight.current) {
      return null;
    }
    inFlight.current = true;
    requestId.current ??= newRequestId();
    setPending(true);
    setRefusal(null);
    try {
      const answer = await run(requestId.current);
      requestId.current = null;
      return answer;
    } catch (error) {
      const next = commandRefusal(command, error);
      if (next.reread) {
        // the plan is read again: what comes after is a new gesture
        requestId.current = null;
      }
      setRefusal(next);
      return null;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }, [command, run]);
  return { pending, refuse, refusal, reset, send };
}

/** What changes on the Free and what the store keeps: the same in both dialogs (AC-22 to AC-24). */
function WhatChanges({ plan }: { plan: BillingPlanView }) {
  return (
    <InsetBlock className="grid gap-2 p-3">
      <h3 className={cn("m-0", H2_CLASS)}>O que muda no Free</h3>
      <ul className="m-0 grid list-disc gap-1 pl-5 text-muted-foreground">
        {FREE_CHANGES.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <h3 className={cn("m-0", H2_CLASS)}>O que fica guardado</h3>
      <p className="m-0 text-muted-foreground">{keptText(plan)}</p>
    </InsetBlock>
  );
}

function RefusalAlert({
  focusOnShow = false,
  onReread,
  refusal,
}: {
  /** In a dialog, the notice may be under the fold at 360 px: the focus takes it into view. */
  focusOnShow?: boolean;
  onReread: () => void;
  refusal: Refusal;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusOnShow) {
      ref.current?.focus();
    }
  }, [focusOnShow, refusal]);
  return (
    <Alert
      className="focus-ring"
      ref={ref}
      tabIndex={focusOnShow ? -1 : undefined}
      variant="destructive"
    >
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription stacked>
        {refusal.text}
        {refusal.reread ? (
          <Button onClick={onReread} size="sm" type="button" variant="outline">
            Atualizar
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/** Closing a dialog, except while its command is on its way: the answer decides what the screen shows. */
function useDialogExits(
  pending: boolean,
  onOpenChange: (open: boolean) => void
) {
  const guarded = useCallback(
    (next: boolean) => {
      if (!pending) {
        onOpenChange(next);
      }
    },
    [onOpenChange, pending]
  );
  const back = useCallback(() => onOpenChange(false), [onOpenChange]);
  return { back, guarded };
}

interface CommandDialogProps {
  onOpenChange: (open: boolean) => void;
  onOutcome: (outcome: CommandOutcome) => void;
  onReread: () => void;
  open: boolean;
  organizationId: string;
  plan: BillingPlanView;
}

/** "Cancelar a renovação": one dialog with the true loss, what stays and the optional reason; no second step. */
function CancelRenewalDialog({
  onOpenChange,
  onOutcome,
  onReread,
  open,
  organizationId,
  plan,
}: CommandDialogProps) {
  const [reason, setReason] = useState("");
  const run = useCallback(
    (requestId: string) =>
      orpcClient.billing.cancelRenewal({
        organizationId,
        reason: reasonOf(reason),
        requestId,
      }),
    [organizationId, reason]
  );
  const { pending, refusal, reset, send } = useOwnerCommand("cancel", run);
  const { back, guarded } = useDialogExits(pending, onOpenChange);
  useEffect(() => {
    if (open) {
      reset();
      setReason("");
    }
  }, [open, reset]);
  const typeReason = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => setReason(event.target.value),
    []
  );
  const confirm = useCallback(async () => {
    const answer = await send();
    if (answer !== null) {
      onOutcome({
        kind: "cancelled",
        text: cancelledText(answer.result, answer.accessEndsAt),
      });
      onOpenChange(false);
      onReread();
    }
  }, [onOpenChange, onOutcome, onReread, send]);
  const reread = useCallback(() => {
    onOpenChange(false);
    onReread();
  }, [onOpenChange, onReread]);
  const text = cancelDialogText(plan);
  const atLimit = reason.length >= REASON_MAX;
  return (
    <Dialog onOpenChange={guarded} open={open}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>{text.description}</DialogDescription>
        </DialogHeader>
        <WhatChanges plan={plan} />
        <p className="sr-only" role="status">
          {atLimit ? REASON_LIMIT_TEXT : ""}
        </p>
        <Field>
          <FieldLabel htmlFor="subscription-cancel-reason">
            Por que está cancelando? <OptionalMark />
          </FieldLabel>
          <Textarea
            aria-describedby={
              atLimit
                ? "subscription-cancel-reason-hint subscription-cancel-reason-limit"
                : "subscription-cancel-reason-hint"
            }
            id="subscription-cancel-reason"
            maxLength={REASON_MAX}
            onChange={typeReason}
            readOnly={pending}
            placeholder="Ex.: ficou caro, não uso o catálogo…"
            value={reason}
          />
          <FieldDescription id="subscription-cancel-reason-hint">
            {REASON_HINT}
          </FieldDescription>
          {atLimit ? (
            <FieldDescription id="subscription-cancel-reason-limit">
              {REASON_LIMIT_TEXT}
            </FieldDescription>
          ) : null}
        </Field>
        {refusal ? (
          <RefusalAlert focusOnShow onReread={reread} refusal={refusal} />
        ) : null}
        <DialogFooter>
          <Button
            aria-disabled={pending || undefined}
            onClick={pending ? undefined : back}
            type="button"
            variant="outline"
          >
            Continuar no Pro
          </Button>
          <Button
            aria-disabled={pending || undefined}
            className={WRAPPING_LABEL_CLASS}
            onClick={pending ? undefined : confirm}
            type="button"
          >
            {pending ? "Cancelando…" : text.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Desistir e receber o reembolso": the amount, that the Pro ends now and what stays (AC-34). */
function RefundDialog({
  amount,
  onClosed,
  onOpenChange,
  onOutcome,
  onReread,
  open,
  organizationId,
  plan,
}: CommandDialogProps & { amount: string; onClosed: () => void }) {
  const run = useCallback(
    (requestId: string) =>
      orpcClient.billing.requestRefund({ organizationId, requestId }),
    [organizationId]
  );
  const { pending, refusal, reset, send } = useOwnerCommand("refund", run);
  const { back, guarded } = useDialogExits(pending, onOpenChange);
  useEffect(() => {
    if (open) {
      reset();
    }
  }, [open, reset]);
  const confirm = useCallback(async () => {
    const answer = await send();
    if (answer !== null) {
      onOutcome(
        answer.result === "refund_requested"
          ? { amount: answer.amount, kind: "refund_requested" }
          : { kind: "refund_pending" }
      );
      onOpenChange(false);
      onReread();
    }
  }, [onOpenChange, onOutcome, onReread, send]);
  const reread = useCallback(() => {
    onOpenChange(false);
    onReread();
  }, [onOpenChange, onReread]);
  const closedWhenDone = useCallback(
    (opened: boolean) => {
      if (!opened) {
        onClosed();
      }
    },
    [onClosed]
  );
  const text = refundDialogText(amount);
  return (
    <Dialog
      onOpenChange={guarded}
      onOpenChangeComplete={closedWhenDone}
      open={open}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>
            <MoneyText inline text={text.description} />
          </DialogDescription>
        </DialogHeader>
        <WhatChanges plan={plan} />
        {refusal ? (
          <RefusalAlert focusOnShow onReread={reread} refusal={refusal} />
        ) : null}
        <DialogFooter>
          <Button
            aria-disabled={pending || undefined}
            onClick={pending ? undefined : back}
            type="button"
            variant="outline"
          >
            Continuar no Pro
          </Button>
          <Button
            aria-disabled={pending || undefined}
            className={WRAPPING_LABEL_CLASS}
            onClick={pending ? undefined : confirm}
            type="button"
            variant="destructive"
          >
            {pending
              ? "Pedindo o reembolso…"
              : "Desistir e receber o reembolso"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * "Pagar a cobrança pendente" (AC-43), only when the server says the page exists: the page of the charge that failed,
 * opened apart with `noopener`, and the plan read again when the person comes back. The address is the payer's: kept
 * on this screen only, for the link that opens it again.
 */
function OverduePayment({
  onReread,
  organizationId,
  plan,
}: {
  onReread: () => void;
  organizationId: string;
  plan: BillingPlanView;
}) {
  const [opened, setOpened] = useState<string | null>(null);
  const run = useCallback(
    (requestId: string) =>
      orpcClient.billing.openOverduePayment({ organizationId, requestId }),
    [organizationId]
  );
  const { pending, refuse, refusal, send } = useOwnerCommand("overdue", run);
  const open = useCallback(async () => {
    const answer = await send();
    if (answer === null) {
      return;
    }
    const url = safeOverduePaymentUrl(answer.handoff.url);
    if (url === null) {
      refuse(unsafeOverdueRefusal());
      return;
    }
    setOpened(url);
    window.open(url, "_blank", "noopener,noreferrer");
  }, [refuse, send]);
  // back from the provider's page: the payment may have been made
  useEffect(() => {
    if (opened === null) {
      return;
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        onReread();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [onReread, opened]);
  return (
    <InsetBlock className="grid justify-items-start gap-2 p-3">
      <p className="m-0 text-muted-foreground">{overdueText(plan)}</p>
      <Button
        aria-disabled={pending || undefined}
        className={cn(WRAPS, "max-md:w-full")}
        onClick={pending ? undefined : open}
        type="button"
      >
        <ExternalLinkIcon aria-hidden="true" />
        {pending ? "Abrindo…" : "Pagar a cobrança pendente"}
      </Button>
      {opened ? (
        <p className={cn(SUPPORT_CLASS, "m-0")}>
          A página de pagamento abriu em outra aba. Se não abriu,{" "}
          <TextLink
            inline
            href={opened}
            rel="noopener noreferrer"
            target="_blank"
          >
            abra a página de pagamento
          </TextLink>
          . Depois de pagar, volte aqui.
        </p>
      ) : null}
      {refusal ? <RefusalAlert onReread={onReread} refusal={refusal} /> : null}
    </InsetBlock>
  );
}

function ActionRow({ children, hint }: { children: ReactNode; hint: string }) {
  return (
    <div className="flex flex-col items-start gap-x-3 gap-y-1.5 sm:flex-row sm:items-center">
      {children}
      <p className={cn(SUPPORT_CLASS, "m-0")}>
        <MoneyText inline text={hint} />
      </p>
    </div>
  );
}

/**
 * The actions under the plan: pay the charge that failed, cancel the renewal and the right of withdrawal, each only
 * where the plan says it holds; the dialogs are the screen's, so the notice of a refund not done may open one too.
 */
export function PlanActions({
  dialog,
  onDialog,
  onOutcome,
  onReread,
  organizationId,
  outcome,
  plan,
  title,
}: {
  dialog: CommandDialog | null;
  onDialog: (dialog: CommandDialog | null) => void;
  onOutcome: (outcome: CommandOutcome) => void;
  onReread: () => void;
  organizationId: string;
  outcome: CommandOutcome | null;
  plan: BillingPlanView;
  title?: RefObject<HTMLHeadingElement | null>;
}) {
  const { refund } = plan;
  // AS-43 asks for the server's page; a renewal already cancelled is not told to cancel it to change the card
  const overdue =
    plan.state === "grace" &&
    plan.recovery === "provider_page" &&
    !plan.renewalCancelled;
  const graceCancelled =
    plan.state === "grace" &&
    plan.recovery === "provider_page" &&
    plan.renewalCancelled;
  const cancel = canCancelRenewal(plan);
  const refundByApp = refund !== null && refund.via === "app";
  const showRefundButton = refundByApp && !plan.refundPending;
  const support = refund !== null && refund.via === "suporte";
  // the dialog of the refund stays while it is open, even if the window closes meanwhile: its answer is said there
  const lastAmount = useRef<string | null>(null);
  if (refundByApp) {
    lastAmount.current = refund.amount;
  }
  const refundAmount = lastAmount.current;
  const close = useCallback(
    (open: boolean) => {
      if (!open) {
        onDialog(null);
      }
    },
    [onDialog]
  );
  const askCancel = useCallback(() => onDialog("cancel"), [onDialog]);
  const askRefund = useCallback(() => onDialog("refund"), [onDialog]);
  const outcomeText = outcomeTextOf(outcome, plan);
  const refundFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    showRefundButton,
    title
  );
  // the button left while the dialog was open (the window ended): closing it unconfirmed drops the focus on the page;
  // only an outcome that came with this dialog open holds the focus, an older one says nothing about it
  const outcomeAtOpen = useRef<CommandOutcome | null>(null);
  const focusStays = useRef<boolean>(false);
  focusStays.current = showRefundButton || outcome !== outcomeAtOpen.current;
  const refundDialogClosed = useCallback(() => {
    focusLater(() => {
      if (!focusStays.current && focusIsLost()) {
        title?.current?.focus({ preventScroll: true });
      }
    });
  }, [title]);
  // with nothing else left the whole block unmounts at once, dialog included, and its own completion never comes
  const dialogBefore = useRef<CommandDialog | null>(null);
  useEffect(() => {
    if (dialogBefore.current !== "refund" && dialog === "refund") {
      outcomeAtOpen.current = outcome;
    }
    if (dialogBefore.current === "refund" && dialog === null) {
      refundDialogClosed();
    }
    dialogBefore.current = dialog;
  }, [dialog, outcome, refundDialogClosed]);
  // the button that opened the dialog may be gone with the plan read again: the focus goes to what was done
  const outcomeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (outcome !== null) {
      outcomeRef.current?.focus();
    }
  }, [outcome]);
  if (
    !(
      outcomeText ||
      overdue ||
      graceCancelled ||
      cancel ||
      showRefundButton ||
      support ||
      dialog !== null
    )
  ) {
    return null;
  }
  return (
    <div className="grid gap-3 border-t pt-(--card-spacing)">
      {outcomeText ? (
        <Alert className="focus-ring" ref={outcomeRef} tabIndex={-1}>
          <AlertDescription>
            <MoneyText inline text={outcomeText} />
          </AlertDescription>
        </Alert>
      ) : null}
      {overdue ? (
        <OverduePayment
          onReread={onReread}
          organizationId={organizationId}
          plan={plan}
        />
      ) : null}
      {graceCancelled ? (
        <InsetBlock className="p-3">
          <p className="m-0 text-muted-foreground">{cancelledGraceText()}</p>
        </InsetBlock>
      ) : null}
      {cancel ? (
        <ActionRow hint={cancelHint(plan)}>
          <Button
            className={WRAPS}
            onClick={askCancel}
            type="button"
            variant="outline"
          >
            Cancelar a renovação
          </Button>
        </ActionRow>
      ) : null}
      {showRefundButton ? (
        <ActionRow hint={refundHint(refund)}>
          <Button
            className={WRAPS}
            onBlur={refundFocus.onBlur}
            onClick={askRefund}
            onFocus={refundFocus.onFocus}
            type="button"
            variant="outline"
          >
            Desistir e receber o reembolso
          </Button>
        </ActionRow>
      ) : null}
      {support ? (
        <p className="m-0 text-muted-foreground">
          <MoneyText inline text={supportRefundText(refund)} />
        </p>
      ) : null}
      <CancelRenewalDialog
        onOpenChange={close}
        onOutcome={onOutcome}
        onReread={onReread}
        open={dialog === "cancel" && cancel}
        organizationId={organizationId}
        plan={plan}
      />
      {refundAmount === null ? null : (
        <RefundDialog
          amount={refundAmount}
          onClosed={refundDialogClosed}
          onOpenChange={close}
          onOutcome={onOutcome}
          onReread={onReread}
          open={dialog === "refund"}
          organizationId={organizationId}
          plan={plan}
        />
      )}
    </div>
  );
}

/** The line of what the last command did; none for a refund not done, which the plan's notice says (AS-42). */
function outcomeTextOf(
  outcome: CommandOutcome | null,
  plan: BillingPlanView
): string | null {
  switch (outcome?.kind) {
    case "cancelled":
      return outcome.text;
    case "refund_requested":
      return refundRequestedText(outcome.amount, plan);
    default:
      return null;
  }
}

/** "Tentar o reembolso de novo", inside the notice of the refund not done, while the app may still do it (AS-42). */
export function RefundRetry({
  onDialog,
  plan,
}: {
  onDialog: (dialog: CommandDialog) => void;
  plan: BillingPlanView;
}) {
  const retry = useCallback(() => onDialog("refund"), [onDialog]);
  const { refund } = plan;
  if (!plan.refundPending || refund === null || refund.via !== "app") {
    return null;
  }
  return (
    <Button onClick={retry} size="sm" type="button" variant="destructive">
      Tentar o reembolso de novo
    </Button>
  );
}
