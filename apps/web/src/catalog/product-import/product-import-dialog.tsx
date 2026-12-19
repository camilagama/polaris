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
  RECEIPT_FILE_COPY,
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
  /** The way the dialog opens on when the address or the Estoque asks for the entry of stock; anything else keeps the way it was left. */
  openIn?: ImportMode;
}

/** Mounted already open for the entry of stock (the lazy chunk arrived after the address asked), it starts there, not one frame later. */
function startingMode(
  open: boolean,
  openIn: ImportMode | undefined
): ImportMode {
  return open && openIn === "receipts" ? "receipts" : "products";
}

function firstFocus() {
  return document.getElementById(IMPORT_PICK_BUTTON_ID) ?? true;
}

function fileStepProps(
  receipts: boolean,
  product: ReturnType<typeof useProductImport>,
  receipt: ReturnType<typeof useReceiptImport>
) {
  const [productState, productActions] = product;
  const [receiptState, receiptActions] = receipt;
  const [shown, actions] = receipts
    ? ([receiptState, receiptActions] as const)
    : ([productState, productActions] as const);
  return {
    ...(receipts ? { copy: RECEIPT_FILE_COPY } : {}),
    fileName: shown.file?.name ?? null,
    onChoose: actions.chooseFile,
    onRead: actions.readFile,
    problem: shown.fileProblem,
    reading: shown.reading,
  };
}

export function ProductImportDialog({
  categories,
  finalFocus,
  onClose,
  onClosed,
  onEntered,
  onShowProducts,
  open,
  openIn,
}: ProductImportDialogProps) {
  const { organization } = useCurrentOrganization();
  const online = useConnectionOnline();
  const productImport = useProductImport({
    categories,
    onEntered,
    online,
  });
  const receiptImport = useReceiptImport({ online });
  const [state, productActions] = productImport;
  const [receipt, receiptActions] = receiptImport;
  // the file of each way is kept while the other is chosen, as the dialog keeps it while it is closed
  const [mode, setMode] = useState<ImportMode>(() =>
    startingMode(open, openIn)
  );
  useEffect(() => {
    if (open && openIn === "receipts") {
      setMode("receipts");
    }
  }, [open, openIn]);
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
      productActions.reset();
      receiptActions.reset();
      setMode("products");
    }
    onClosed();
  }, [done, onClosed, productActions, receiptActions]);
  const guarded = useGuardedDialog({
    busy,
    onClosed: handleClosed,
    onDismiss: onClose,
  });
  const handleCancel = useCallback(() => {
    productActions.reset();
    receiptActions.reset();
    setMode("products");
    onClose();
  }, [onClose, productActions, receiptActions]);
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

  const fileProps = fileStepProps(receipts, productImport, receiptImport);
  const choice = (
    <ImportModeChoice
      disabled={fileProps.reading}
      mode={mode}
      onChange={setMode}
    />
  );
  // the file step of both ways is the same element at the same place, so the choice on top keeps its focus when the way changes
  const fileStep = (
    <ImportFileStep
      bodyRef={bodyRef}
      {...fileProps}
      offline={offline}
      onCancel={handleCancel}
      online={online}
      top={choice}
    />
  );
  let body: ReactNode;
  if (receipts) {
    body =
      receipt.step.kind === "file" || receipt.plan === null ? (
        fileStep
      ) : (
        <ReceiptImportBody
          actions={receiptActions}
          bodyRef={bodyRef}
          offline={offline}
          onClose={onClose}
          onStop={handleStop}
          online={online}
          state={receipt}
          stopping={stopping}
          timeZone={organization.timezone}
        />
      );
  } else if (step.kind === "file" || state.plan === null) {
    body = fileStep;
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
