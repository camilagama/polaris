import {
  type ComponentProps,
  type FormEvent,
  type Ref,
  useCallback,
  useRef,
  useState,
} from "react";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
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
import { HelpTip } from "@/ui/help-tip";
import { ConnectionRequiredDialogNotice } from "../app-shell/connection-required-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import { orpcClient } from "../lib/orpc";
import { useHoldSwap } from "../lib/unsent-work";
import { OperationFailureNotice } from "./operation-failure-notice";
import {
  backToCancelEditing,
  CANCELLATION_EXPLANATION,
  CANCELLATION_REASONS,
  cancelDiscardCancel,
  cancelFailed,
  cancellationReasonLabel,
  cancelSubmitLabel,
  cancelSuccessMessage,
  CANCELLATION_HELP,
  DISCARDED_ATTEMPT_MESSAGE,
  discardLockedCancel,
  editCancelNote,
  editCancelReason,
  initialCancelState,
  isCancelDraftChanged,
  cancelUnreadMessage,
  isCancelLocked,
  mapCancelError,
  noteCounterText,
  openCancel,
  prepareCancelSubmission,
  requestDiscardCancel,
  reviewCancel,
  type SaleChange,
  visibleCancelErrors,
} from "./sale-cancellation-model";
import { OperationActions } from "./sale-operation-actions";
import { ReasonFields } from "./sale-reason-fields";
import { useStepFocus } from "./use-step-focus";

const newId = () => crypto.randomUUID();

const CANCEL_TITLE = "Cancelar venda";

/* the (i) of the title comes before the form: focus goes to the reason, not to the (i) */
const focusReason = () => document.getElementById("sale-cancel-reason") ?? true;

interface CancelPanelProps {
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
  /** Asks the screen to close the dialog (it never closes by itself, and not while an attempt is in flight). */
  onClose: () => void;
  /** Called when the sale changed on the server: reload it and show the notice. */
  onSaleChanged: (change: SaleChange) => void;
  open: boolean;
  organizationId: string;
  saleId: string;
  saleItemCount: number;
}

interface CancelReviewNoticeProps {
  noticeRef: Ref<HTMLDivElement>;
  reasonCode: string;
  reasonNote: string;
}

/**
 * The second step: the effect once, and the chosen reason as a line of text. It takes the place of the form, in a
 * block set back into the card (muted fill, no border).
 */
export function CancelReviewNotice({
  noticeRef,
  reasonCode,
  reasonNote,
}: CancelReviewNoticeProps) {
  const note = reasonNote.trim();
  return (
    <Alert
      className="focus-ring border-0 bg-muted p-4"
      ref={noticeRef}
      tabIndex={-1}
    >
      <AlertTitle>Confirme o cancelamento</AlertTitle>
      <AlertDescription stacked>
        <p>{CANCELLATION_EXPLANATION}</p>
        <p>
          Motivo:{" "}
          {cancellationReasonLabel(reasonCode === "" ? null : reasonCode)}
        </p>
        {note === "" ? null : (
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            Observação: {note}
          </p>
        )}
      </AlertDescription>
    </Alert>
  );
}

/** The form as it opens, on the reason. */
function openedCancel() {
  return openCancel(initialCancelState());
}

/**
 * Whole-sale cancellation in two steps, in a form dialog (the whole screen on a phone) that the screen opens from the
 * menu of the title. The sale is preserved; stock comes back item by item and the cancellation cannot be undone. Esc,
 * "Fechar" and the back gesture keep the draft in memory; "Não cancelar" and a finished attempt drop it.
 */
export function SaleCancelPanel({
  finalFocus,
  onClose,
  onSaleChanged,
  open,
  organizationId,
  saleId,
  saleItemCount,
}: CancelPanelProps) {
  const [state, setState] = useState(openedCancel);
  const online = useConnectionOnline();
  useHoldSwap(isCancelDraftChanged(state));
  const inFlight = useRef<boolean>(false);
  const sectionRef = useRef<HTMLDivElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const confirming = state.step === "confirming" || isCancelLocked(state);
  const focusFirstField = useStepFocus(confirming, noticeRef, sectionRef);

  const handleClose = useCallback(() => {
    if (!isCancelLocked(state)) {
      onClose();
    }
  }, [onClose, state]);
  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!next) {
        handleClose();
      }
    },
    [handleClose]
  );
  // only "Não cancelar", and an attempt that ended (accepted, or discarded), throw the draft away, once the dialog has
  // faded; Esc, "Fechar" and the back gesture of a phone keep it
  const ended = useRef<boolean>(false);
  const discard = useRef<boolean>(false);
  const handleGiveUp = useCallback(() => {
    if (!isCancelLocked(state)) {
      discard.current = true;
      onClose();
    }
  }, [onClose, state]);
  const handleClosed = useCallback((next: boolean) => {
    if (next) {
      return;
    }
    if (ended.current || discard.current) {
      ended.current = false;
      discard.current = false;
      setState(openedCancel());
    }
  }, []);
  const handleSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
  }, []);
  const handleReasonChange = useCallback(
    (value: string) =>
      setState((current) =>
        editCancelReason(
          current,
          CANCELLATION_REASONS.find(([code]) => code === value)?.[0] ?? ""
        )
      ),
    []
  );
  const handleNoteChange = useCallback(
    (value: string) => setState((current) => editCancelNote(current, value)),
    []
  );
  const handleReview = useCallback(
    () => setState((current) => reviewCancel(current)),
    []
  );
  const handleBack = useCallback(() => {
    setState((current) => backToCancelEditing(current));
    focusFirstField();
  }, [focusFirstField]);
  const handleDiscardRequest = useCallback(
    () => setState((current) => requestDiscardCancel(current)),
    []
  );
  const handleDiscardCancel = useCallback(
    () => setState((current) => cancelDiscardCancel(current)),
    []
  );
  const handleDiscardConfirm = useCallback(() => {
    const discarded = discardLockedCancel(state);
    if (discarded === null) {
      return;
    }
    ended.current = true;
    onClose();
    onSaleChanged({
      message: DISCARDED_ATTEMPT_MESSAGE,
      ok: false,
    });
  }, [onClose, onSaleChanged, state]);

  const handleConfirm = useCallback(async () => {
    if (inFlight.current) {
      return;
    }
    const prepared = prepareCancelSubmission({
      createId: newId,
      organizationId,
      saleId,
      state,
    });
    setState(prepared.state);
    if (!prepared.ok) {
      return;
    }
    inFlight.current = true;
    try {
      const result = await orpcClient.sale.cancel(prepared.request);
      ended.current = true;
      onClose();
      onSaleChanged({
        message: cancelSuccessMessage(result, saleItemCount),
        ok: true,
      });
    } catch (error) {
      setState((current) => cancelFailed(current, error));
      const failure = mapCancelError(error);
      if (failure.reloadDetail) {
        onSaleChanged({
          message: failure.message,
          ok: false,
          unreadMessage: cancelUnreadMessage(failure) ?? undefined,
        });
      }
    } finally {
      inFlight.current = false;
    }
  }, [onClose, onSaleChanged, organizationId, saleId, saleItemCount, state]);
  const handleConfirmEvent = useCallback(() => {
    handleConfirm().catch(() => undefined);
  }, [handleConfirm]);

  const locked = isCancelLocked(state);
  const errors = visibleCancelErrors(state);
  const { draft } = state;
  const submitting = state.submission.phase === "submitting";
  return (
    <Dialog
      disablePointerDismissal
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={handleClosed}
      open={open}
    >
      <DialogContent
        finalFocus={finalFocus}
        // a floor, so the box and its buttons stay put from the form to the review (the class is written here for the Tailwind source scan)
        className="md:min-h-[min(30rem,calc(100dvh-4rem))]"
        initialFocus={focusReason}
        layout="form"
        showCloseButton={!locked}
      >
        <DialogForm onSubmit={handleSubmit}>
          <DialogHeader>
            <div className="flex items-center gap-1">
              <DialogTitle>{CANCEL_TITLE}</DialogTitle>
              <HelpTip about={CANCEL_TITLE}>{CANCELLATION_HELP}</HelpTip>
            </div>
            {confirming ? null : (
              <DialogDescription>{CANCELLATION_EXPLANATION}</DialogDescription>
            )}
          </DialogHeader>
          <DialogBody ref={sectionRef}>
            {confirming ? (
              <CancelReviewNotice
                noticeRef={noticeRef}
                reasonCode={draft.reasonCode}
                reasonNote={draft.reasonNote}
              />
            ) : (
              <ReasonFields
                errors={errors}
                legend="Motivo do cancelamento"
                noteCounter={noteCounterText(draft)}
                onNoteChange={handleNoteChange}
                onReasonChange={handleReasonChange}
                prefix="sale-cancel"
                reasonCode={draft.reasonCode}
                reasonNote={draft.reasonNote}
                reasons={CANCELLATION_REASONS}
              />
            )}
            <OperationFailureNotice
              onDiscardCancel={handleDiscardCancel}
              onDiscardConfirm={handleDiscardConfirm}
              onDiscardRequest={handleDiscardRequest}
              submission={state.submission}
              warning="O cancelamento pode já ter sido registrado."
            />
          </DialogBody>
          {confirming ? (
            <ConnectionRequiredDialogNotice online={online}>
              Cancelar a venda precisa de conexão.
            </ConnectionRequiredDialogNotice>
          ) : null}
          <DialogFooter>
            <OperationActions
              closeLabel="Não cancelar"
              confirming={confirming}
              confirmLabel={cancelSubmitLabel(state)}
              destructive
              locked={locked}
              onBack={handleBack}
              onClose={handleGiveUp}
              onConfirm={handleConfirmEvent}
              onReview={handleReview}
              online={online}
              retrying={state.submission.phase === "locked"}
              reviewLabel="Revisar cancelamento"
              submitting={submitting}
            />
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}
