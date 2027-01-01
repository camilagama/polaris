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
  DISCARDED_ATTEMPT_MESSAGE,
  type SaleChange,
} from "./sale-cancellation-model";
import { OperationActions } from "./sale-operation-actions";
import { ReasonFields } from "./sale-reason-fields";
import {
  backToReturnEditing,
  cancelDiscardReturn,
  discardLockedReturn,
  editRestocked,
  editReturned,
  editReturnNote,
  editReturnReason,
  initialReturnState,
  isReturnDraftChanged,
  isReturnLocked,
  mapReturnError,
  returnUnreadMessage,
  openReturn,
  prepareReturnSubmission,
  RETURN_REASONS,
  type ReturnReview,
  type ReturnTableRow,
  requestDiscardReturn,
  returnExplanation,
  returnFailed,
  RETURN_HELP,
  returnNoteCounterText,
  returnReview,
  returnSubmitLabel,
  returnSuccessMessage,
  reviewReturn,
  visibleReturnErrors,
} from "./sale-return-model";
import { ReturnTable } from "./sale-return-table";
import { useStepFocus } from "./use-step-focus";

const newId = () => crypto.randomUUID();

const RETURN_TITLE = "Registrar devolução";

/* the (i) of the title comes before the form: focus goes to the first control after it, never to the (i) */
const FIRST_CONTROL =
  ':is(button, input, textarea, [tabindex="0"]):not(:disabled, [tabindex="-1"], [data-slot="help-tip"])';

interface ReturnReviewNoticeProps {
  noticeRef: Ref<HTMLDivElement>;
  review: ReturnReview;
}

export function ReturnReviewNotice({
  noticeRef,
  review,
}: ReturnReviewNoticeProps) {
  return (
    <Alert
      className="focus-ring border-0 bg-muted p-4"
      ref={noticeRef}
      tabIndex={-1}
    >
      <AlertTitle>Confirme a devolução</AlertTitle>
      <AlertDescription stacked>
        <p>Motivo: {review.reasonText}.</p>
        <ul className="grid list-disc gap-0.5 pl-5">
          {review.lines.map((line) => (
            <li key={line.key}>{line.text}</li>
          ))}
        </ul>
        <p>{review.totalsText}</p>
        <p>Não dá para desfazer.</p>
      </AlertDescription>
    </Alert>
  );
}

interface ReturnPanelProps {
  finalFocus: ComponentProps<typeof DialogContent>["finalFocus"];
  /** Asks the screen to close the dialog (it never closes by itself, and not while an attempt is in flight). */
  onClose: () => void;
  onSaleChanged: (change: SaleChange) => void;
  open: boolean;
  organizationId: string;
  /** How many parts the sale was paid in; the explanation adds a line when there is more than one. */
  paymentParts: number;
  rows: readonly ReturnTableRow[];
  saleId: string;
}

/** The form as it opens: one blank line for each item that can still be returned. */
function openedReturn(rows: readonly ReturnTableRow[]) {
  return openReturn(initialReturnState(), rows);
}

/**
 * Partial return in two steps, in a form dialog (the whole screen on a phone) that the screen opens from the menu of
 * the title. The sale is preserved; stock returns only for the quantities marked "Volta ao estoque", and Polaris
 * processes no refund. Esc, "Fechar" and the back gesture keep the draft in memory; "Não devolver" and a finished attempt drop it.
 */
export function SaleReturnPanel({
  finalFocus,
  onClose,
  onSaleChanged,
  open,
  organizationId,
  paymentParts,
  rows,
  saleId,
}: ReturnPanelProps) {
  const [state, setState] = useState(() => openedReturn(rows));
  const online = useConnectionOnline();
  useHoldSwap(isReturnDraftChanged(state));
  const inFlight = useRef<boolean>(false);
  const sectionRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstControl = useCallback(
    () => formRef.current?.querySelector<HTMLElement>(FIRST_CONTROL) ?? true,
    []
  );
  const noticeRef = useRef<HTMLDivElement>(null);
  const confirming = state.step === "confirming" || isReturnLocked(state);
  const focusFirstField = useStepFocus(confirming, noticeRef, sectionRef);

  const handleClose = useCallback(() => {
    if (!isReturnLocked(state)) {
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
  // only "Não devolver", and an attempt that ended (accepted, or discarded), throw the draft away, once the dialog has
  // faded; Esc, "Fechar" and the back gesture of a phone keep it
  const ended = useRef<boolean>(false);
  const discard = useRef<boolean>(false);
  const handleGiveUp = useCallback(() => {
    if (!isReturnLocked(state)) {
      discard.current = true;
      onClose();
    }
  }, [onClose, state]);
  const handleClosed = useCallback(
    (next: boolean) => {
      if (next) {
        return;
      }
      if (ended.current || discard.current) {
        ended.current = false;
        discard.current = false;
        setState(openedReturn(rows));
      }
    },
    [rows]
  );
  const handleSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
  }, []);
  const handleReturned = useCallback(
    (position: number, text: string) =>
      setState((current) => editReturned(current, position, text)),
    []
  );
  const handleRestocked = useCallback(
    (position: number, text: string) =>
      setState((current) => editRestocked(current, position, text)),
    []
  );
  const handleReasonChange = useCallback(
    (value: string) =>
      setState((current) =>
        editReturnReason(
          current,
          RETURN_REASONS.find(([code]) => code === value)?.[0] ?? ""
        )
      ),
    []
  );
  const handleNoteChange = useCallback(
    (value: string) => setState((current) => editReturnNote(current, value)),
    []
  );
  const handleReview = useCallback(
    () => setState((current) => reviewReturn(current)),
    []
  );
  const handleBack = useCallback(() => {
    setState((current) => backToReturnEditing(current));
    focusFirstField();
  }, [focusFirstField]);
  const handleDiscardRequest = useCallback(
    () => setState((current) => requestDiscardReturn(current)),
    []
  );
  const handleDiscardCancel = useCallback(
    () => setState((current) => cancelDiscardReturn(current)),
    []
  );
  const handleDiscardConfirm = useCallback(() => {
    const discarded = discardLockedReturn(state);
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
    const prepared = prepareReturnSubmission({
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
      const result = await orpcClient.sale.return(prepared.request);
      ended.current = true;
      onClose();
      onSaleChanged({ message: returnSuccessMessage(result), ok: true });
    } catch (error) {
      setState((current) => returnFailed(current, error));
      const failure = mapReturnError(error);
      if (failure.reloadDetail) {
        onSaleChanged({
          message: failure.message,
          ok: false,
          unreadMessage: returnUnreadMessage(failure) ?? undefined,
        });
      }
    } finally {
      inFlight.current = false;
    }
  }, [onClose, onSaleChanged, organizationId, saleId, state]);
  const handleConfirmEvent = useCallback(() => {
    handleConfirm().catch(() => undefined);
  }, [handleConfirm]);

  const locked = isReturnLocked(state);
  const review = confirming ? returnReview(state) : null;
  const errors = visibleReturnErrors(state);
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
        initialFocus={focusFirstControl}
        layout="form"
        showCloseButton={!locked}
      >
        <DialogForm onSubmit={handleSubmit} ref={formRef}>
          <DialogHeader>
            <div className="flex items-center gap-1">
              <DialogTitle>{RETURN_TITLE}</DialogTitle>
              <HelpTip about={RETURN_TITLE}>{RETURN_HELP}</HelpTip>
            </div>
            {confirming ? null : (
              <DialogDescription>
                {returnExplanation(paymentParts)}
              </DialogDescription>
            )}
          </DialogHeader>
          <DialogBody ref={sectionRef}>
            {review ? (
              <ReturnReviewNotice noticeRef={noticeRef} review={review} />
            ) : (
              <>
                <ReturnTable
                  draft={state.draft}
                  errors={errors}
                  onRestocked={handleRestocked}
                  onReturned={handleReturned}
                  rows={rows}
                />
                <ReasonFields
                  errors={errors}
                  legend="Motivo da devolução"
                  noteCounter={returnNoteCounterText(state.draft)}
                  onNoteChange={handleNoteChange}
                  onReasonChange={handleReasonChange}
                  prefix="sale-return"
                  reasonCode={state.draft.reasonCode}
                  reasonNote={state.draft.reasonNote}
                  reasons={RETURN_REASONS}
                />
              </>
            )}
            <OperationFailureNotice
              onDiscardCancel={handleDiscardCancel}
              onDiscardConfirm={handleDiscardConfirm}
              onDiscardRequest={handleDiscardRequest}
              submission={state.submission}
              warning="A devolução pode já ter sido registrada."
            />
          </DialogBody>
          {confirming ? (
            <ConnectionRequiredDialogNotice online={online}>
              Registrar a devolução precisa de conexão.
            </ConnectionRequiredDialogNotice>
          ) : null}
          <DialogFooter>
            <OperationActions
              closeLabel="Não devolver"
              confirming={confirming}
              confirmLabel={returnSubmitLabel(state)}
              destructive={false}
              locked={locked}
              onBack={handleBack}
              onClose={handleGiveUp}
              onConfirm={handleConfirmEvent}
              onReview={handleReview}
              online={online}
              retrying={state.submission.phase === "locked"}
              reviewLabel="Revisar devolução"
              submitting={state.submission.phase === "submitting"}
            />
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}
