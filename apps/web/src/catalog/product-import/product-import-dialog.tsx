import type { CategoryReadModel } from "@polaris/contracts";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { useGuardedDialog } from "@/ui/use-guarded-dialog";
import { OfflineNotice } from "../../app-shell/offline-notice";
import { useConnectionOnline } from "../../lib/browser-connection";
import { useCurrentOrganization } from "../../lib/current-organization";
import { calendarDayInTimezone } from "../../lib/dates";
import { useLimitHelp } from "../../subscription/limit-help";
import {
  ImportModeChoice,
  ReceiptImportBody,
} from "../stock-receipt-import/receipt-import-body";
import type { ImportMode } from "../stock-receipt-import/receipt-import-model";
import { useReceiptImport } from "../stock-receipt-import/use-receipt-import";
import { IMPORT_PICK_BUTTON_ID, ImportFileStep } from "./import-file-step";
import {
  IMPORT_OFFLINE_ID,
  ImportStepBar,
  importStepText,
  OFFLINE_DETAIL,
  OFFLINE_DETAIL_AFTER,
  OFFLINE_DETAIL_RUN,
} from "./import-frame";
import { ImportPreviewStep } from "./import-preview-step";
import { ImportResultStep } from "./import-result-step";
import { ImportRunStep } from "./import-run-step";
import { type ImportStep, useProductImport } from "./use-product-import";

/**
 * "Importar planilha" (corte 2.5): one dialog, four steps (the file, the preview, the import, the result), the whole
 * screen on a phone and the centred dialog from 760 px (`layout="form"`, with the step back of the phone). Its
 * code and the reading of the CSV are a chunk of their own, loaded when the person opens the import and kept out of the
 * precache (there is no import offline). Esc and × keep the file and the preview while the page is open; nothing
 * closes the dialog while rows are on their way; after the result it closes for good.
 */

/** The file is kept on the first two steps; once rows went, what matters is where the import continues. */
const OFFLINE_DETAILS: Record<ImportStep["kind"], string> = {
  file: OFFLINE_DETAIL,
  paused: OFFLINE_DETAIL_RUN,
  paused_busy: OFFLINE_DETAIL_RUN,
  preview: OFFLINE_DETAIL,
  result: OFFLINE_DETAIL_AFTER,
  running: OFFLINE_DETAIL_RUN,
};

export interface ProductImportDialogProps {
  categories: readonly CategoryReadModel[];
  /** Where the focus goes back when the dialog closes: the button that opened it, or `true` for the default. */
  finalFocus: () => HTMLElement | boolean;
  /** Closes the dialog (Esc, ×, the step back, "Cancelar"). */
  onClose: () => void;
  /** The dialog finished closing: the page may move the focus to what it says (as after a product made by hand). */
  onClosed: () => void;
  /** Rows entered: the screen reads its products again. */
  onEntered: () => void;
  /** "Ver os produtos": the dialog closes and the list says how many entered, and shows them. */
  onShowProducts: (entered: number) => void;
  open: boolean;
}

function firstFocus() {
  return document.getElementById(IMPORT_PICK_BUTTON_ID) ?? true;
}

export function ProductImportDialog({
  categories,
  finalFocus,
  onClose,
  onClosed,
  onEntered,
  onShowProducts,
  open,
}: ProductImportDialogProps) {
  const { organization } = useCurrentOrganization();
  const online = useConnectionOnline();
  const [state, productActions] = useProductImport({
    categories,
    onEntered,
    online,
  });
  const [receipt, receiptActions] = useReceiptImport({ online });
  // the file of each way is kept while the other is chosen, as the dialog keeps it while it is closed
  const [mode, setMode] = useState<ImportMode>("products");
  const receipts = mode === "receipts";
  const actions = receipts ? receiptActions : productActions;
  const step = receipts ? receipt.step : state.step;
  // the pause of the regime is the run still on its way: it goes on by itself
  const busy = step.kind === "running" || step.kind === "paused_busy";
  const [stopping, setStopping] = useState(false);
  const { help: resultLimitHelp, show: showLimitHelp } = useLimitHelp();
  const bodyRef = useRef<HTMLDivElement>(null);

  // each step starts at its top, read from there; the first one opens on "Escolher arquivo" (`initialFocus`). The pause
  // of the regime is no step of its own: the focus stays where it is, and the status says it
  const stepKind = step.kind === "paused_busy" ? "running" : step.kind;
  useEffect(() => {
    setStopping(false);
    if (stepKind !== "file") {
      bodyRef.current?.focus();
    }
  }, [stepKind]);

  // the server stopped at the limit: the help reads the plan as it is now (corte 1.6)
  const limitAtResult = !receipts && step.kind === "result" && step.limit;
  useEffect(() => {
    if (limitAtResult) {
      showLimitHelp("variants");
    }
  }, [limitAtResult, showLimitHelp]);

  // after the result the dialog closes for good: the next opening starts with a new file
  const done = step.kind === "result";
  const handleClosed = useCallback(() => {
    if (done) {
      actions.reset();
      setMode("products");
    }
    onClosed();
  }, [actions, done, onClosed]);
  const guarded = useGuardedDialog({
    busy,
    onClosed: handleClosed,
    onDismiss: onClose,
  });
  const handleCancel = useCallback(() => {
    actions.reset();
    onClose();
  }, [actions, onClose]);
  const handleStop = useCallback(() => {
    setStopping(true);
    actions.stop();
  }, [actions]);

  const offline = online ? null : (
    <OfflineNotice id={IMPORT_OFFLINE_ID}>
      {OFFLINE_DETAILS[step.kind]}
    </OfflineNotice>
  );
  const today = calendarDayInTimezone(new Date(), organization.timezone);

  const choice = (
    <ImportModeChoice
      disabled={receipts ? receipt.reading : state.reading}
      mode={mode}
      onChange={setMode}
    />
  );
  let body: ReactNode;
  if (receipts) {
    body = (
      <ReceiptImportBody
        actions={receiptActions}
        bodyRef={bodyRef}
        choice={choice}
        offline={offline}
        onCancel={handleCancel}
        onClose={onClose}
        onStop={handleStop}
        online={online}
        state={receipt}
        stopping={stopping}
        timeZone={organization.timezone}
      />
    );
  } else if (step.kind === "file" || state.plan === null) {
    body = (
      <ImportFileStep
        bodyRef={bodyRef}
        fileName={state.file?.name ?? null}
        offline={offline}
        onCancel={handleCancel}
        onChoose={productActions.chooseFile}
        online={online}
        onRead={productActions.readFile}
        problem={state.fileProblem}
        reading={state.reading}
        top={choice}
      />
    );
  } else if (step.kind === "preview" || state.run === null) {
    body = (
      <ImportPreviewStep
        bodyRef={bodyRef}
        limitHelp={state.limitHelp}
        offline={offline}
        onBack={productActions.back}
        onConfirm={productActions.confirm}
        online={online}
        plan={state.plan}
      />
    );
  } else if (step.kind === "result") {
    body = (
      <ImportResultStep
        bodyRef={bodyRef}
        limitHelp={resultLimitHelp}
        offline={offline}
        onAnother={productActions.reset}
        onShowProducts={onShowProducts}
        plan={state.plan}
        run={state.run}
        sameDay={state.startedOn === today}
      />
    );
  } else {
    body = (
      <ImportRunStep
        bodyRef={bodyRef}
        offline={offline}
        onContinue={productActions.continueRun}
        onFinish={productActions.finish}
        online={online}
        onSkip={productActions.skip}
        onStop={handleStop}
        pace={state.pace}
        pause={step.kind === "paused" ? step.pause : null}
        resumeAt={step.kind === "paused_busy" ? step.resumeAt : null}
        run={state.run}
        stopping={stopping}
        timeZone={organization.timezone}
      />
    );
  }

  return (
    <Dialog
      disablePointerDismissal
      onOpenChange={guarded.onOpenChange}
      onOpenChangeComplete={guarded.onOpenChangeComplete}
      open={open}
    >
      <DialogContent
        className="md:max-w-read"
        finalFocus={finalFocus}
        initialFocus={firstFocus}
        layout="form"
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>Importar planilha</DialogTitle>
          <DialogDescription>{importStepText(step.kind)}</DialogDescription>
          <ImportStepBar kind={step.kind} />
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
