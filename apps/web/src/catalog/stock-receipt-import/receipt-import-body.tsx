import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import CircleCheckIcon from "lucide-react/dist/esm/icons/circle-check";
import DownloadIcon from "lucide-react/dist/esm/icons/download";
import {
  type MouseEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useMemo,
  useState,
} from "react";
import { describedByIds } from "@/lib/described-by";
import { FILE_ROWS_LABEL } from "@/lib/import-stop-text";
import { isPlainClick } from "@/lib/plain-click";
import { cn } from "@/lib/utils";
import { Button, WRAPPING_LINK_CLASS } from "@/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/ui/field";
import { Figure } from "@/ui/figure";
import { LinkButton } from "@/ui/link-button";
import { Progress } from "@/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/ui/radio-group";
import { ResultAlert } from "@/ui/result-notice";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { StatusLine } from "@/ui/status-line";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useLeavingClick } from "@/ui/use-leaving-click";
import { useStepClicks } from "@/ui/use-step-clicks";
import { navigateInApp } from "../../app-shell/address";
import { useListLeave } from "../../lib/list-return-leave";
import { useCurrentOrganization } from "../../lib/current-organization";
import type { ImportFileCopy } from "../product-import/import-file-step";
import {
  downloadCsv,
  IMPORT_OFFLINE_ID,
  StepFrame,
  useRunFooterClicks,
} from "../product-import/import-frame";
import {
  estimateText,
  FAILED_KIND_LABELS,
  type ImportPause,
  nothingToImportText,
} from "../product-import/import-model";
import {
  ImportRowsTable,
  type ImportTableRow,
} from "../product-import/import-rows-table";
import { stockProductLinks } from "../products-link-model";
import {
  canSkipReceipt,
  IMPORT_MODE_OPTIONS,
  type ImportMode,
  RECEIPT_INTRO,
  RECEIPT_RESEND_NOTE,
  RECEIPT_TEMPLATE_NAME,
  type ReceiptFailedRow,
  type ReceiptPlan,
  receiptButtonLabel,
  receiptBusyPauseText,
  receiptCounts,
  receiptDownloadLabel,
  receiptDurationText,
  receiptFailedCsv,
  receiptFailedRows,
  receiptPauseText,
  receiptPreviewRows,
  receiptProgressTitle,
  receiptProgressValueText,
  receiptResultTexts,
  receiptRowsToSend,
  receiptStopLabel,
  receiptTemplateCsv,
  skipReceiptTexts,
} from "./receipt-import-model";
import { type ReceiptRun, summarizeReceipts } from "./receipt-send";
import type {
  ReceiptImportActions,
  ReceiptImportState,
} from "./use-receipt-import";

/**
 * The second way of the "Importar planilha" (Produtos): the steps of an entry of stock by spreadsheet, in the frame, the
 * step bar and the table of the import of products, and the choice that tells the two apart on the first step. The
 * state and the run live in `useReceiptImport`, in the dialog, so closing and opening the dialog keeps the file.
 */

const CHOICE_ID = "import-mode";
const NOTHING_TO_RECEIVE_ID = "receipt-import-nothing";
const SKIP_HELP_ID = "receipt-import-skip-help";
const FAILED_FILE_NAME = "linhas-que-nao-entraram.csv";
/** The stop button keeps its width through its labels, as in the import of products. */
const STOP_BUTTON_WIDTH = "min-w-60";

export const RECEIPT_FILE_COPY: ImportFileCopy = {
  fileUse:
    "O arquivo não é guardado: ele é lido neste aparelho e só as linhas aceitas são enviadas.",
  howTo: (
    <>
      <p className="text-pretty">
        Colunas: Nome, Quantidade e Custo de cada unidade, as três obrigatórias.
        O Polaris acha o produto pelo nome, sem diferença de maiúsculas. Produto
        com variantes, arquivado ou com o mesmo nome de outro tem a entrada
        feita pelo Estoque.
      </p>
      <p className="text-pretty">
        Exemplo de linha: Nome “Camiseta básica”, Quantidade “10”, Custo de cada
        unidade “18,00”. O modelo traz só os nomes das colunas.
      </p>
      <p className="text-pretty">
        Para salvar como CSV, no Excel: Arquivo &gt; Salvar como &gt; CSV UTF-8.
        No Google Planilhas: Arquivo &gt; Fazer download &gt; CSV.
      </p>
    </>
  ),
  intro: RECEIPT_INTRO,
  notes: <p className={SUPPORT_CLASS}>{RECEIPT_RESEND_NOTE}</p>,
  templateCsv: receiptTemplateCsv,
  templateName: RECEIPT_TEMPLATE_NAME,
};

interface ImportModeChoiceProps {
  disabled: boolean;
  mode: ImportMode;
  onChange: (mode: ImportMode) => void;
}

/** The first thing the first step asks: whether the file registers products that are new or gives entry to the ones the store has. */
export function ImportModeChoice({
  disabled,
  mode,
  onChange,
}: ImportModeChoiceProps) {
  const handleChange = useCallback(
    (value: unknown) => {
      const chosen = IMPORT_MODE_OPTIONS.find(([option]) => option === value);
      if (chosen) {
        onChange(chosen[0]);
      }
    },
    [onChange]
  );
  return (
    <RadioGroup
      aria-label="O que a planilha faz"
      disabled={disabled}
      id={CHOICE_ID}
      onValueChange={handleChange}
      value={mode}
    >
      {IMPORT_MODE_OPTIONS.map(([option, label, description]) => (
        <FieldLabel htmlFor={`${CHOICE_ID}-${option}`} key={option}>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>{label}</FieldTitle>
              <FieldDescription>{description}</FieldDescription>
            </FieldContent>
            <RadioGroupItem id={`${CHOICE_ID}-${option}`} value={option} />
          </Field>
        </FieldLabel>
      ))}
    </RadioGroup>
  );
}

type Filter = "all" | "error";

function tableRow(
  row: ReturnType<typeof receiptPreviewRows>[number]
): ImportTableRow {
  return {
    label: row.label,
    name: row.name,
    reason: row.reason,
    rowNumber: row.rowNumber,
    tone: row.tone,
  };
}

interface PreviewStepProps {
  bodyRef: Ref<HTMLDivElement>;
  offline: ReactNode;
  onBack: () => void;
  onConfirm: () => void;
  online: boolean;
  plan: ReceiptPlan;
}

/** Step 2: what enters (with the balance before and after) and what does not and why, before anything is written. */
function ReceiptPreviewStep({
  bodyRef,
  offline,
  onBack,
  onConfirm,
  online,
  plan,
}: PreviewStepProps) {
  const rows = useMemo(() => receiptPreviewRows(plan), [plan]);
  const { onPurpose } = useStepClicks({ newStep: true });
  const errors = plan.refused.length;
  const [filter, setFilter] = useState<Filter>(errors > 0 ? "error" : "all");
  const count = plan.ready.length;
  const off = count === 0 || !online;
  let offReason: string | undefined;
  if (!online) {
    offReason = IMPORT_OFFLINE_ID;
  } else if (count === 0) {
    offReason = NOTHING_TO_RECEIVE_ID;
  }
  const [total, ...groups] = receiptCounts(plan);
  const options: ReadonlyArray<readonly [Filter, string]> = [
    ["all", `Todas (${rows.length})`],
    ["error", `Com erro (${errors})`],
  ];
  return (
    <StepFrame
      bodyRef={bodyRef}
      footer={
        <>
          <Button onClick={onBack} size="xl" type="button" variant="outline">
            Voltar
          </Button>
          <Button
            aria-describedby={off ? offReason : undefined}
            aria-disabled={off || undefined}
            {...(off ? undefined : onPurpose(onConfirm))}
            size="xl"
            type="button"
          >
            {receiptButtonLabel(count)}
          </Button>
        </>
      }
      offline={offline}
    >
      <div className="grid gap-1">
        <p className="font-medium">{total}</p>
        <ul className="grid gap-0.5 pl-1">
          {groups.map((line) => (
            <li className="flex items-baseline gap-2" key={line}>
              <span aria-hidden="true">·</span>
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </div>
      {count === 0 ? (
        <StatusLine id={NOTHING_TO_RECEIVE_ID}>
          {nothingToImportText(plan)}
        </StatusLine>
      ) : (
        <p className={SUPPORT_CLASS}>{receiptDurationText(count)}</p>
      )}
      {plan.ignoredHeaders.length > 0 ? (
        <ul className={cn(SUPPORT_CLASS, "grid gap-0.5")}>
          {plan.ignoredHeaders.map((header, index) => (
            <li key={`${index}:${header}`}>A coluna “{header}” não é usada.</li>
          ))}
        </ul>
      ) : null}
      {errors > 0 ? (
        <SegmentedFilter
          label={FILE_ROWS_LABEL}
          onSelect={setFilter}
          options={options}
          surface="popover"
          value={filter}
        />
      ) : null}
      <ImportRowsTable
        caption={`${FILE_ROWS_LABEL}: ${filter === "all" ? "Todas" : "Com erro"}`}
        key={filter}
        markHeader="Situação"
        rows={rows
          .filter((row) => filter === "all" || row.tone === "problem")
          .map(tableRow)}
      />
    </StepFrame>
  );
}

interface RunFooterProps {
  offline: boolean;
  onContinue: () => void;
  onFinish: () => void;
  onSkip: () => void;
  onStop: () => void;
  pause: ImportPause | null;
  resumeAt: number | null;
  skip: { button: string } | null;
  stopping: boolean;
}

function RunFooter({
  offline,
  onContinue,
  onFinish,
  onSkip,
  onStop,
  pause,
  resumeAt,
  skip,
  stopping,
}: RunFooterProps) {
  const swapping = useRunFooterClicks();
  if (pause === null) {
    const label = receiptStopLabel(resumeAt, stopping);
    return (
      <Button
        aria-disabled={stopping || undefined}
        className={STOP_BUTTON_WIDTH}
        {...(stopping ? undefined : swapping(onStop))}
        size="xl"
        type="button"
        variant="outline"
      >
        {label}
      </Button>
    );
  }
  const reason = offline ? IMPORT_OFFLINE_ID : undefined;
  return (
    <>
      <Button {...swapping(onFinish)} size="xl" type="button" variant="outline">
        Ver o resultado
      </Button>
      {skip ? (
        <Button
          aria-describedby={describedByIds(reason, SKIP_HELP_ID)}
          aria-disabled={offline || undefined}
          {...(offline ? undefined : swapping(onSkip))}
          size="xl"
          type="button"
          variant="outline"
        >
          {skip.button}
        </Button>
      ) : null}
      <Button
        aria-describedby={reason}
        aria-disabled={offline || undefined}
        {...(offline ? undefined : swapping(onContinue))}
        size="xl"
        type="button"
      >
        Continuar de onde parou
      </Button>
    </>
  );
}

interface RunStepProps {
  actions: ReceiptImportActions;
  bodyRef: Ref<HTMLDivElement>;
  offline: ReactNode;
  online: boolean;
  onStop: () => void;
  run: ReceiptRun;
  state: ReceiptImportState;
  stopping: boolean;
  timeZone: string;
}

/** Step 3: the rows answered of the rows sent, never a promised time, and the pauses as in the import of products. */
function ReceiptRunStep({
  actions,
  bodyRef,
  offline,
  onStop,
  online,
  run,
  state,
  stopping,
  timeZone,
}: RunStepProps) {
  const { pace, step } = state;
  const pause = step.kind === "paused" ? step.pause : null;
  const resumeAt = step.kind === "paused_busy" ? step.resumeAt : null;
  const summary = summarizeReceipts(run);
  const entered = summary.entered + summary.repeated;
  const count = run.rows.length;
  const done = run.nextIndex;
  const left = count - done;
  const skip =
    pause !== null && canSkipReceipt(pause, run) ? skipReceiptTexts(run) : null;
  const estimate =
    pause === null && resumeAt === null && pace !== null
      ? estimateText(done - pace.fromIndex, Date.now() - pace.startedAt, left)
      : null;
  const valueText = useCallback(
    () => receiptProgressValueText(done, count),
    [count, done]
  );
  return (
    <StepFrame
      bodyRef={bodyRef}
      footer={
        <RunFooter
          offline={!online}
          onContinue={actions.continueRun}
          onFinish={actions.finish}
          onSkip={actions.skip}
          onStop={onStop}
          pause={pause}
          resumeAt={resumeAt}
          skip={skip}
          stopping={stopping}
        />
      }
      offline={offline}
    >
      <div aria-live="polite" className="grid gap-1" role="status">
        {pause === null && resumeAt !== null ? (
          <p className="font-medium">
            {receiptBusyPauseText(resumeAt, timeZone)}
          </p>
        ) : null}
        {pause === null && resumeAt === null ? (
          <p className="font-medium">{receiptProgressTitle(count)}</p>
        ) : null}
        {pause === null ? null : (
          <p className="font-medium">
            {receiptPauseText(pause, entered, left)}
          </p>
        )}
      </div>
      <Progress
        aria-label="Progresso da entrada"
        getAriaValueText={valueText}
        max={count}
        value={done}
      >
        <span className={SUPPORT_CLASS}>
          <Figure>{done}</Figure> de <Figure>{count}</Figure>
        </span>
      </Progress>
      {estimate ? <p className={SUPPORT_CLASS}>{estimate}</p> : null}
      {pause === null ? (
        <p className={SUPPORT_CLASS}>
          Você pode continuar usando o Polaris em outra aba. Não feche esta
          tela. Se fechar, abra o mesmo arquivo de novo no mesmo dia: o que já
          entrou não soma outra vez.
        </p>
      ) : null}
      {skip ? (
        <p className={SUPPORT_CLASS} id={SKIP_HELP_ID}>
          {skip.help}
        </p>
      ) : null}
      {pause?.kind === "refused" ? (
        <ResultAlert tone="error">
          O que entrou fica. Confira o saldo no Estoque antes de continuar.
        </ResultAlert>
      ) : null}
    </StepFrame>
  );
}

interface ResultStepProps {
  bodyRef: Ref<HTMLDivElement>;
  offline: ReactNode;
  onAnother: () => void;
  onClose: () => void;
  plan: ReceiptPlan;
  run: ReceiptRun | null;
}

function failedTableRow(row: ReceiptFailedRow): ImportTableRow {
  return {
    label: FAILED_KIND_LABELS[row.kind],
    name: row.name,
    reason: row.reason,
    rowNumber: row.rowNumber,
    tone: row.kind === "error" ? "problem" : "warning",
  };
}

const STOCK_HREF = "/inventory";

/**
 * "Ver o estoque": the dialog closes and the Estoque opens with no load of the page. A click that asks for a new tab or
 * window keeps the browser's own way and the dialog stays on the result.
 */
function SeeStockButton({ onLeave }: { onLeave: () => void }) {
  const keepList = useListLeave();
  const leave = useLeavingClick(onLeave, () => {
    keepList();
    navigateInApp(STOCK_HREF);
  });
  const { onPurpose } = useStepClicks({ newStep: true });
  const { onClick: holdRepeated, onPointerDown } = onPurpose();
  const handleClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      // only the click that would leave the result is held: a held one is prevented, so `leave` ignores it
      if (isPlainClick(event)) {
        holdRepeated(event);
      }
      leave(event);
    },
    [holdRepeated, leave]
  );
  return (
    <LinkButton
      href={STOCK_HREF}
      onClick={handleClick}
      onPointerDown={onPointerDown}
      size="xl"
      variant="ghost"
    >
      Ver o estoque
    </LinkButton>
  );
}

/** Step 4: what entered, what was already in from an earlier send, and what did not, with the CSV of those to send again. */
function ReceiptResultStep({
  bodyRef,
  offline,
  onAnother,
  onClose,
  plan,
  run,
}: ResultStepProps) {
  const { organization } = useCurrentOrganization();
  const entered = run ? summarizeReceipts(run).entered : 0;
  const texts = receiptResultTexts(plan, run);
  const showStock =
    stockProductLinks(organization.role).toStock &&
    (entered > 0 || texts.unconfirmed !== null);
  const failed = useMemo(() => receiptFailedRows(plan, run), [plan, run]);
  const rows = useMemo(() => failed.map(failedTableRow), [failed]);
  const toSend = useMemo(() => receiptRowsToSend(failed), [failed]);
  // "Ver o resultado" stands where these come to be
  const { onPurpose } = useStepClicks({ newStep: true });
  const handleDownload = useCallback(
    () => downloadCsv(FAILED_FILE_NAME, receiptFailedCsv(failed)),
    [failed]
  );
  const Icon = entered > 0 ? CircleCheckIcon : CircleAlertIcon;
  return (
    <StepFrame
      bodyRef={bodyRef}
      footer={
        <>
          {showStock ? <SeeStockButton onLeave={onClose} /> : null}
          <Button
            {...onPurpose(onAnother)}
            size="xl"
            type="button"
            variant="outline"
          >
            Dar entrada com outro arquivo
          </Button>
          <Button {...onPurpose(onClose)} size="xl" type="button">
            Concluir
          </Button>
        </>
      }
      offline={offline}
    >
      <div className="flex gap-3" role="status">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="grid gap-0.5">
          <p className="font-medium">{texts.title}</p>
          {texts.repeated ? <p>{texts.repeated}</p> : null}
          {texts.notEntered ? <p>{texts.notEntered}</p> : null}
          {texts.unconfirmed ? <p>{texts.unconfirmed}</p> : null}
        </div>
      </div>
      {texts.sameFile ? (
        <p className={SUPPORT_CLASS}>{texts.sameFile}</p>
      ) : null}
      {texts.resend ? <p className={SUPPORT_CLASS}>{texts.resend}</p> : null}
      {texts.registered ? (
        <p className={SUPPORT_CLASS}>{texts.registered}</p>
      ) : null}
      <ImportRowsTable
        caption="Linhas que não entraram"
        markHeader="Motivo"
        rows={rows}
      />
      {toSend.length > 0 ? (
        <Button
          className={cn("w-fit", WRAPPING_LINK_CLASS)}
          onClick={handleDownload}
          size="sm"
          type="button"
          variant="ghost"
        >
          <DownloadIcon aria-hidden="true" data-icon="inline-start" />
          {receiptDownloadLabel(toSend.length)}
        </Button>
      ) : null}
    </StepFrame>
  );
}

export interface ReceiptImportBodyProps {
  actions: ReceiptImportActions;
  bodyRef: Ref<HTMLDivElement>;
  offline: ReactNode;
  onClose: () => void;
  online: boolean;
  onStop: () => void;
  state: ReceiptImportState;
  stopping: boolean;
  timeZone: string;
}

/** The step the entry is on after the file: the preview, the sending (with its pauses) or the result. The file step is the dialog's, shared with the way of products. */
export function ReceiptImportBody({
  actions,
  bodyRef,
  offline,
  onClose,
  onStop,
  online,
  state,
  stopping,
  timeZone,
}: ReceiptImportBodyProps) {
  const { plan, run, step } = state;
  if (step.kind === "file" || plan === null) {
    return null;
  }
  if (step.kind === "preview" || run === null) {
    return (
      <ReceiptPreviewStep
        bodyRef={bodyRef}
        offline={offline}
        onBack={actions.back}
        onConfirm={actions.confirm}
        online={online}
        plan={plan}
      />
    );
  }
  if (step.kind === "result") {
    return (
      <ReceiptResultStep
        bodyRef={bodyRef}
        offline={offline}
        onAnother={actions.reset}
        onClose={onClose}
        plan={plan}
        run={run}
      />
    );
  }
  return (
    <ReceiptRunStep
      actions={actions}
      bodyRef={bodyRef}
      offline={offline}
      online={online}
      onStop={onStop}
      run={run}
      state={state}
      stopping={stopping}
      timeZone={timeZone}
    />
  );
}
