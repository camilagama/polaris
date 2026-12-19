import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import CircleCheckIcon from "lucide-react/dist/esm/icons/circle-check";
import DownloadIcon from "lucide-react/dist/esm/icons/download";
import {
  type ChangeEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { Figure } from "@/ui/figure";
import { Progress } from "@/ui/progress";
import { ResultAlert } from "@/ui/result-notice";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { StatusLine } from "@/ui/status-line";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useGuardedDialog } from "@/ui/use-guarded-dialog";
import { OfflineNotice } from "../../app-shell/offline-notice";
import {
  downloadCsv,
  IMPORT_OFFLINE_ID,
  ImportStepBar,
  importStepText,
  OFFLINE_DETAIL,
  OFFLINE_DETAIL_AFTER,
  OFFLINE_DETAIL_RUN,
  StepFrame,
} from "../../catalog/product-import/import-frame";
import type {
  ImportPause,
  ImportStep,
} from "../../catalog/product-import/import-model";
import {
  ImportRowsTable,
  type ImportTableRow,
  type RowMarkTone,
} from "../../catalog/product-import/import-rows-table";
import {
  IMPORT_MAX_MEGABYTES,
  IMPORT_MAX_ROWS,
} from "../../catalog/product-import-csv";
import { IMPORT_CALL_INTERVAL_MS } from "../../catalog/product-import-send";
import { useConnectionOnline } from "../../lib/browser-connection";
import {
  CUSTOMER_SITUATION_LABELS,
  type CustomerRowSituation,
  customerDurationText,
  customerEnteredAndLeft,
  customerFailedCsv,
  customerFailedCsvLabel,
  customerFailedRows,
  customerImportButtonLabel,
  customerNothingToImportText,
  customerPreviewCounts,
  customerPreviewRows,
  customerProgressTitle,
  customerProgressValueText,
  customerResultTexts,
  customerTemplateCsv,
  FAILED_KIND_LABELS,
  type FailedKind,
  summarizeCustomerImport,
} from "./customer-import-model";
import {
  type CustomerImportRun,
  type CustomerImportState,
  useCustomerImport,
} from "./use-customer-import";

/**
 * "Importar planilha" of Clientes: the dialog of the import of products with its four steps (the file, the preview,
 * the import, the result), the same frame, step bar and table, and the words of customers. Its code is a chunk of its
 * own, loaded when the person opens the import, and kept out of the precache (there is no import offline). Esc and ×
 * keep the file and the preview while the page is open; nothing closes the dialog while rows are on their way; after
 * the result it closes for good.
 */

const FILE_NAME_ID = "customer-import-file-name";
const FILE_HINT_ID = "customer-import-file-hint";
const PREVIEW_REASON_ID = "customer-import-preview-reason";
const NOTHING_TO_IMPORT_ID = "customer-import-nothing";
const SKIP_HELP_ID = "customer-import-skip-help";
export const CUSTOMER_IMPORT_PICK_BUTTON_ID = "customer-import-pick";
const TEMPLATE_NAME = "modelo-importacao-clientes.csv";
const FAILED_FILE_NAME = "linhas-que-nao-entraram.csv";
const STOP_BUTTON_WIDTH = "min-w-60";

const OFFLINE_DETAILS: Record<ImportStep["kind"], string> = {
  file: OFFLINE_DETAIL,
  paused: OFFLINE_DETAIL_RUN,
  paused_busy: OFFLINE_DETAIL_RUN,
  preview: OFFLINE_DETAIL,
  result: OFFLINE_DETAIL_AFTER,
  running: OFFLINE_DETAIL_RUN,
};

interface StepProps {
  bodyRef: Ref<HTMLDivElement>;
  offline: ReactNode;
}

interface FileStepProps extends StepProps {
  fileName: string | null;
  onCancel: () => void;
  onChoose: (file: File | null) => void;
  online: boolean;
  onRead: () => void;
  problem: string | null;
  reading: boolean;
}

function previewReasonId(online: boolean, fileName: string | null): string {
  if (!online) {
    return IMPORT_OFFLINE_ID;
  }
  return fileName === null ? PREVIEW_REASON_ID : FILE_NAME_ID;
}

/** Step 1: the file and the template; under "Como montar a planilha" what the person only needs to build the file. */
function FileStep({
  bodyRef,
  fileName,
  offline,
  onCancel,
  onChoose,
  onRead,
  online,
  problem,
  reading,
}: FileStepProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const handlePick = useCallback(() => inputRef.current?.click(), []);
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChoose(event.target.files?.[0] ?? null);
      event.target.value = "";
    },
    [onChoose]
  );
  const handleTemplate = useCallback(
    () => downloadCsv(TEMPLATE_NAME, customerTemplateCsv()),
    []
  );
  const off = fileName === null || !online || reading;
  const needsFile = online && fileName === null;
  return (
    <StepFrame
      bodyRef={bodyRef}
      footer={
        <>
          <Button onClick={onCancel} size="xl" type="button" variant="outline">
            Cancelar
          </Button>
          <div className="grid gap-1.5 md:justify-items-end">
            <Button
              aria-describedby={
                off ? previewReasonId(online, fileName) : undefined
              }
              aria-disabled={off || undefined}
              onClick={off ? undefined : onRead}
              size="xl"
              type="button"
            >
              {reading ? "Lendo o arquivo…" : "Ver a prévia"}
            </Button>
            {needsFile ? (
              <p
                className={cn(
                  SUPPORT_CLASS,
                  "md:-ms-80 md:w-max md:whitespace-nowrap"
                )}
                id={PREVIEW_REASON_ID}
              >
                Escolha um arquivo primeiro.
              </p>
            ) : null}
          </div>
        </>
      }
      offline={offline}
    >
      <div className="grid gap-1">
        <p>
          Cria clientes novos a partir de um arquivo CSV. Não altera nem apaga
          os clientes que já existem.
        </p>
        <p className={SUPPORT_CLASS} id={FILE_HINT_ID}>
          CSV, até {IMPORT_MAX_ROWS} linhas e {IMPORT_MAX_MEGABYTES} MB. O
          arquivo não é guardado: ele é lido neste aparelho e só as linhas
          aceitas são enviadas.
        </p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          aria-describedby={`${FILE_NAME_ID} ${FILE_HINT_ID}`}
          id={CUSTOMER_IMPORT_PICK_BUTTON_ID}
          onClick={handlePick}
          type="button"
          variant="outline"
        >
          Escolher arquivo
        </Button>
        <span
          className={cn(SUPPORT_CLASS, "min-w-0 [overflow-wrap:anywhere]")}
          id={FILE_NAME_ID}
          role="status"
        >
          {fileName === null ? (
            "Nenhum arquivo escolhido"
          ) : (
            <bdi>{fileName}</bdi>
          )}
        </span>
        <input
          accept=".csv,text/csv"
          aria-hidden="true"
          aria-label="Escolher arquivo"
          className="sr-only"
          onChange={handleChange}
          ref={inputRef}
          tabIndex={-1}
          type="file"
        />
      </div>
      {problem ? <ResultAlert tone="error">{problem}</ResultAlert> : null}
      <div className="grid justify-items-start gap-3">
        <Button
          onClick={handleTemplate}
          size="sm"
          type="button"
          variant="ghost"
        >
          <DownloadIcon aria-hidden="true" data-icon="inline-start" />
          Baixar modelo
        </Button>
        <Collapsible>
          <CollapsibleTrigger
            className="group/how"
            render={<Button size="sm" type="button" variant="ghost" />}
          >
            <ChevronDownIcon
              aria-hidden="true"
              className="group-data-[panel-open]/how:rotate-180"
              data-icon="inline-start"
            />
            Como montar a planilha
          </CollapsibleTrigger>
          <CollapsiblePanel
            className={cn(SUPPORT_CLASS, "grid gap-2 pt-1 pl-1")}
          >
            <p className="text-pretty">
              Colunas: Nome (obrigatória), Telefone, E-mail, Observações. Cada
              cliente precisa de ao menos um telefone ou um e-mail. O modelo
              traz só os nomes das colunas: cada linha que você escrever embaixo
              vira um cliente.
            </p>
            <p className="text-pretty">
              Exemplo de linha: Nome “Ana Lima”, Telefone “(11) 98888-7777”,
              E-mail “ana@exemplo.com”.
            </p>
            <p className="text-pretty">
              Quem já está na loja com o mesmo telefone ou e-mail, mesmo
              arquivado, não é criado de novo e não muda.
            </p>
            <p className="text-pretty">
              Para salvar como CSV, no Excel: Arquivo &gt; Salvar como &gt; CSV
              UTF-8. No Google Planilhas: Arquivo &gt; Fazer download &gt; CSV.
            </p>
          </CollapsiblePanel>
        </Collapsible>
      </div>
    </StepFrame>
  );
}

type Filter = "all" | "error" | "exists";

const FILTERS: ReadonlyArray<readonly [Filter, string]> = [
  ["all", "Todas"],
  ["error", "Com erro"],
  ["exists", "Já existem"],
];

const TONES: Record<CustomerRowSituation, RowMarkTone> = {
  enters: "entered",
  error: "problem",
  exists: "left_out",
};

interface PreviewStepProps extends StepProps {
  onBack: () => void;
  onConfirm: () => void;
  online: boolean;
  plan: NonNullable<CustomerImportState["plan"]>;
}

/** Step 2: what is created, what is not and why, before anything is written. */
function PreviewStep({
  bodyRef,
  offline,
  onBack,
  onConfirm,
  online,
  plan,
}: PreviewStepProps) {
  const rows = useMemo(() => customerPreviewRows(plan), [plan]);
  const counts = useMemo(() => {
    const found = new Map<Filter, number>([["all", rows.length]]);
    for (const row of rows) {
      if (row.situation !== "enters") {
        found.set(row.situation, (found.get(row.situation) ?? 0) + 1);
      }
    }
    return found;
  }, [rows]);
  const shown = FILTERS.filter(([key]) => (counts.get(key) ?? 0) > 0);
  const [filter, setFilter] = useState<Filter>(
    shown.find(([value]) => value !== "all")?.[0] ?? "all"
  );
  const selected = FILTERS.find(([value]) => value === filter)?.[1] ?? "";
  const count = plan.toSend.length;
  const off = count === 0 || !online;
  const offReason = online ? NOTHING_TO_IMPORT_ID : IMPORT_OFFLINE_ID;
  const [total, ...groups] = customerPreviewCounts(plan);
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
            onClick={off ? undefined : onConfirm}
            size="xl"
            type="button"
          >
            {customerImportButtonLabel(count)}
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
        <StatusLine id={NOTHING_TO_IMPORT_ID}>
          {customerNothingToImportText(plan)}
        </StatusLine>
      ) : (
        <p className={SUPPORT_CLASS}>
          {customerDurationText(count, IMPORT_CALL_INTERVAL_MS)}
        </p>
      )}
      <SegmentedFilter
        label="Linhas do arquivo"
        onSelect={setFilter}
        options={shown.map(
          ([value, label]) =>
            [value, `${label} (${counts.get(value) ?? 0})`] as const
        )}
        surface="popover"
        value={filter}
      />
      <ImportRowsTable
        caption={`Linhas do arquivo: ${selected}`}
        key={filter}
        markHeader="Situação"
        rows={rows
          .filter((row) => filter === "all" || row.situation === filter)
          .map(
            (row): ImportTableRow => ({
              label: CUSTOMER_SITUATION_LABELS[row.situation],
              name: row.name,
              reason: row.reason,
              rowNumber: row.rowNumber,
              tone: TONES[row.situation],
            })
          )}
      />
    </StepFrame>
  );
}

const PAUSE_LEAD: Record<Exclude<ImportPause["kind"], "refused">, string> = {
  interrupted: "O Polaris não respondeu a esta linha.",
  offline: "Sem conexão.",
  rate_limited: "O envio está ocupado agora. Espere um minuto e continue.",
  stopped: "Importação parada.",
};

function pauseText(pause: ImportPause, entered: number, left: number) {
  const lead =
    pause.kind === "refused" ? pause.message : PAUSE_LEAD[pause.kind];
  return `${lead} ${customerEnteredAndLeft(entered, left)}`;
}

interface RunStepProps extends StepProps {
  onContinue: () => void;
  onFinish: () => void;
  online: boolean;
  onSkip: () => void;
  onStop: () => void;
  pause: ImportPause | null;
  run: CustomerImportRun;
  stopping: boolean;
}

function skipOffer(
  pause: ImportPause | null,
  run: CustomerImportRun
): { button: string; help: string } | null {
  const row = run.rows[run.nextIndex];
  if (pause?.kind !== "interrupted" || row === undefined) {
    return null;
  }
  return {
    button: `Pular a linha ${row.rowNumber}`,
    help: `A linha ${row.rowNumber} (${row.profile.name}) não teve resposta do Polaris. Se pular, ela fica como não confirmada: confira na lista de clientes antes de cadastrar de novo.`,
  };
}

interface RunFooterProps {
  offline: boolean;
  onContinue: () => void;
  onFinish: () => void;
  onSkip: () => void;
  onStop: () => void;
  pause: ImportPause | null;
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
  skip,
  stopping,
}: RunFooterProps) {
  if (pause === null) {
    return (
      <Button
        aria-disabled={stopping || undefined}
        className={STOP_BUTTON_WIDTH}
        onClick={stopping ? undefined : onStop}
        size="xl"
        type="button"
        variant="outline"
      >
        {stopping ? "Parando depois desta linha…" : "Parar depois desta linha"}
      </Button>
    );
  }
  const reason = offline ? IMPORT_OFFLINE_ID : undefined;
  return (
    <>
      <Button onClick={onFinish} size="xl" type="button" variant="outline">
        Ver o resultado
      </Button>
      {skip ? (
        <Button
          aria-describedby={reason ? `${reason} ${SKIP_HELP_ID}` : SKIP_HELP_ID}
          aria-disabled={offline || undefined}
          onClick={offline ? undefined : onSkip}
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
        onClick={offline ? undefined : onContinue}
        size="xl"
        type="button"
      >
        Continuar de onde parou
      </Button>
    </>
  );
}

/** Step 3: the rows answered of the rows sent, never a promised time. */
function RunStep({
  bodyRef,
  offline,
  onContinue,
  onFinish,
  online,
  onSkip,
  onStop,
  pause,
  run,
  stopping,
}: RunStepProps) {
  const count = run.rows.length;
  const done = run.nextIndex;
  const left = count - done;
  const skip = skipOffer(pause, run);
  const valueText = useCallback(
    () => customerProgressValueText(done, count),
    [count, done]
  );
  return (
    <StepFrame
      bodyRef={bodyRef}
      footer={
        <RunFooter
          offline={!online}
          onContinue={onContinue}
          onFinish={onFinish}
          onSkip={onSkip}
          onStop={onStop}
          pause={pause}
          skip={skip}
          stopping={stopping}
        />
      }
      offline={offline}
    >
      <div aria-live="polite" className="grid gap-1" role="status">
        <p className="font-medium">
          {pause === null
            ? customerProgressTitle(count)
            : pauseText(pause, summarizeCustomerImport(run).entered, left)}
        </p>
      </div>
      <Progress
        aria-label="Progresso da importação"
        getAriaValueText={valueText}
        max={count}
        value={done}
      >
        <span className={SUPPORT_CLASS}>
          <Figure>{done}</Figure> de <Figure>{count}</Figure>
        </span>
      </Progress>
      {pause === null ? (
        <p className={SUPPORT_CLASS}>
          Você pode continuar usando o Polaris em outra aba. Não feche esta
          tela. Se fechar, abra a mesma planilha de novo: quem já entrou não é
          repetido.
        </p>
      ) : null}
      {skip ? (
        <p className={SUPPORT_CLASS} id={SKIP_HELP_ID}>
          {skip.help}
        </p>
      ) : null}
      {pause?.kind === "refused" ? (
        <ResultAlert tone="error">
          O que entrou fica. Confira antes de continuar.
        </ResultAlert>
      ) : null}
    </StepFrame>
  );
}

const RESULT_TONES: Record<FailedKind, RowMarkTone> = {
  error: "problem",
  not_entered: "left_out",
  unconfirmed: "warning",
};

interface ResultStepProps extends StepProps {
  onAnother: () => void;
  onShowCustomers: (entered: number) => void;
  plan: NonNullable<CustomerImportState["plan"]>;
  run: CustomerImportRun | null;
}

/** Step 4: what was created, what was not and what already existed, said once in a status; the rows that did not enter. */
function ResultStep({
  bodyRef,
  offline,
  onAnother,
  onShowCustomers,
  plan,
  run,
}: ResultStepProps) {
  const entered = run ? summarizeCustomerImport(run).entered : 0;
  const texts = customerResultTexts(plan, run);
  const failed = useMemo(() => customerFailedRows(plan, run), [plan, run]);
  const rows = useMemo(
    () =>
      failed.map(
        (row): ImportTableRow => ({
          label: FAILED_KIND_LABELS[row.kind],
          name: row.source.name.trim(),
          reason: row.reason,
          rowNumber: row.rowNumber,
          tone: RESULT_TONES[row.kind],
        })
      ),
    [failed]
  );
  const handleShow = useCallback(
    () => onShowCustomers(entered),
    [entered, onShowCustomers]
  );
  const handleDownload = useCallback(
    () => downloadCsv(FAILED_FILE_NAME, customerFailedCsv(failed)),
    [failed]
  );
  const Icon = entered > 0 ? CircleCheckIcon : CircleAlertIcon;
  return (
    <StepFrame
      bodyRef={bodyRef}
      footer={
        <>
          <Button onClick={onAnother} size="xl" type="button" variant="outline">
            Importar outro arquivo
          </Button>
          <Button onClick={handleShow} size="xl" type="button">
            Ver os clientes
          </Button>
        </>
      }
      offline={offline}
    >
      <div className="flex gap-3" role="status">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <div className="grid gap-0.5">
          <p className="font-medium">{texts.title}</p>
          {texts.notEntered ? <p>{texts.notEntered}</p> : null}
          {texts.existing ? <p>{texts.existing}</p> : null}
          {texts.unconfirmed ? <p>{texts.unconfirmed}</p> : null}
        </div>
      </div>
      <ImportRowsTable
        caption="Linhas que não entraram"
        markHeader="Motivo"
        rows={rows}
      />
      {failed.length > 0 ? (
        <Button
          className="w-fit"
          onClick={handleDownload}
          size="sm"
          type="button"
          variant="ghost"
        >
          <DownloadIcon aria-hidden="true" data-icon="inline-start" />
          {customerFailedCsvLabel(failed)}
        </Button>
      ) : null}
    </StepFrame>
  );
}

export interface CustomerImportDialogProps {
  /** Where the focus goes back when the dialog closes: the button that opened it, or `true` for the default. */
  finalFocus: () => HTMLElement | boolean;
  onClose: () => void;
  /** The dialog finished closing: the page may move the focus to what it says. */
  onClosed: () => void;
  /** Rows entered: the screen reads its customers again. */
  onEntered: () => void;
  /** "Ver os clientes": the dialog closes and the list says how many entered. */
  onShowCustomers: (entered: number) => void;
  open: boolean;
}

function firstFocus() {
  return document.getElementById(CUSTOMER_IMPORT_PICK_BUTTON_ID) ?? true;
}

export function CustomerImportDialog({
  finalFocus,
  onClose,
  onClosed,
  onEntered,
  onShowCustomers,
  open,
}: CustomerImportDialogProps) {
  const online = useConnectionOnline();
  const [state, actions] = useCustomerImport({ onEntered, online });
  const { step } = state;
  const busy = step.kind === "running";
  const [stopping, setStopping] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStopping(false);
    if (step.kind !== "file") {
      bodyRef.current?.focus();
    }
  }, [step.kind]);

  const done = step.kind === "result";
  const handleClosed = useCallback(() => {
    if (done) {
      actions.reset();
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

  let body: ReactNode;
  if (step.kind === "file" || state.plan === null) {
    body = (
      <FileStep
        bodyRef={bodyRef}
        fileName={state.file?.name ?? null}
        offline={offline}
        onCancel={handleCancel}
        onChoose={actions.chooseFile}
        online={online}
        onRead={actions.readFile}
        problem={state.fileProblem}
        reading={state.reading}
      />
    );
  } else if (step.kind === "preview" || state.run === null) {
    body = (
      <PreviewStep
        bodyRef={bodyRef}
        offline={offline}
        onBack={actions.back}
        onConfirm={actions.confirm}
        online={online}
        plan={state.plan}
      />
    );
  } else if (step.kind === "result") {
    body = (
      <ResultStep
        bodyRef={bodyRef}
        offline={offline}
        onAnother={actions.reset}
        onShowCustomers={onShowCustomers}
        plan={state.plan}
        run={state.run}
      />
    );
  } else {
    body = (
      <RunStep
        bodyRef={bodyRef}
        offline={offline}
        onContinue={actions.continueRun}
        onFinish={actions.finish}
        online={online}
        onSkip={actions.skip}
        onStop={handleStop}
        pause={step.kind === "paused" ? step.pause : null}
        run={state.run}
        stopping={stopping}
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
