import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down";
import DownloadIcon from "lucide-react/dist/esm/icons/download";
import {
  type ChangeEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useRef,
} from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/ui/collapsible";
import { ResultAlert } from "@/ui/result-notice";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useStepClicks } from "@/ui/use-step-clicks";
import { IMPORT_MAX_MEGABYTES, IMPORT_MAX_ROWS } from "../product-import-csv";
import { downloadCsv, IMPORT_OFFLINE_ID, StepFrame } from "./import-frame";
import { importTemplateCsv } from "./import-model";

const FILE_NAME_ID = "product-import-file-name";
const FILE_HINT_ID = "product-import-file-hint";
export const IMPORT_PREVIEW_REASON_ID = "product-import-preview-reason";
export const IMPORT_PICK_BUTTON_ID = "product-import-pick";
const TEMPLATE_NAME = "modelo-importacao-produtos.csv";

/** What the step says of the file it asks for, and the template it offers: the import of products by default. */
export interface ImportFileCopy {
  /** What follows the format and the limits, in the same paragraph. */
  fileUse: string;
  /** What goes under "Como montar a planilha". */
  howTo: ReactNode;
  /** The sentence on top of the step. */
  intro: string;
  /** More support lines, under the one of the format and the limits. */
  notes?: ReactNode;
  templateCsv: () => string;
  templateName: string;
}

const PRODUCT_FILE_COPY: ImportFileCopy = {
  fileUse: "O arquivo não é guardado.",
  howTo: (
    <>
      <p className="text-pretty">
        Colunas: Nome (obrigatória), Preço de tabela, Quantidade, Custo de cada
        unidade, Categoria, Descrição. O modelo traz só os nomes das colunas:
        cada linha que você escrever embaixo vira um produto.
      </p>
      <p className="text-pretty">
        Exemplo de linha: Nome “Camiseta básica”, Preço de tabela “49,90”,
        Quantidade “10”, Custo de cada unidade “18,00”. Quantidade e custo
        vazios criam só o produto.
      </p>
      <p className="text-pretty">
        Para salvar como CSV, no Excel: Arquivo &gt; Salvar como &gt; CSV UTF-8.
        No Google Planilhas: Arquivo &gt; Fazer download &gt; CSV.
      </p>
    </>
  ),
  intro:
    "Cria produtos novos a partir de um arquivo CSV. Nada do que já existe muda ou some.",
  templateCsv: importTemplateCsv,
  templateName: TEMPLATE_NAME,
};

interface ImportFileStepProps {
  bodyRef: Ref<HTMLDivElement>;
  /** The words of the step; the import of products when not given. */
  copy?: ImportFileCopy;
  fileName: string | null;
  offline: ReactNode;
  onCancel: () => void;
  onChoose: (file: File | null) => void;
  online: boolean;
  onRead: () => void;
  problem: string | null;
  reading: boolean;
  /** What the person chooses first, above the text: which import the file is for. */
  top?: ReactNode;
}

/** Why "Ver a prévia" is off, as the id of the sentence the button points to: the connection, the missing file, or the read in flight. */
function previewReasonId(online: boolean, fileName: string | null): string {
  if (!online) {
    return IMPORT_OFFLINE_ID;
  }
  return fileName === null ? IMPORT_PREVIEW_REASON_ID : FILE_NAME_ID;
}

/**
 * Step 1: the file and the template, in two lines of text, and under "Como montar a planilha" what the person only
 * needs when building the file (the columns, an example row, how to save a spreadsheet as CSV). The native file
 * control says "Choose file" in the browser's language: the control is a button and the name of the file in
 * Portuguese, and the input stays out of the way (not focusable, not read), as in the images of a product.
 */
export function ImportFileStep({
  bodyRef,
  copy = PRODUCT_FILE_COPY,
  fileName,
  onCancel,
  onChoose,
  onRead,
  offline,
  online,
  problem,
  reading,
  top,
}: ImportFileStepProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // "Voltar" of the preview stands where "Cancelar" comes to be
  const { onPurpose } = useStepClicks({ newStep: true });
  const handlePick = useCallback(() => inputRef.current?.click(), []);
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChoose(event.target.files?.[0] ?? null);
      // the same file chosen again (fixed and saved) is a change too
      event.target.value = "";
    },
    [onChoose]
  );
  const handleTemplate = useCallback(
    () => downloadCsv(copy.templateName, copy.templateCsv()),
    [copy]
  );
  const off = fileName === null || !online || reading;
  // no file yet is said in words under the button; no connection is said by the notice on top
  const needsFile = online && fileName === null;
  return (
    <StepFrame
      bodyRef={bodyRef}
      footer={
        <>
          <Button
            {...onPurpose(onCancel)}
            size="xl"
            type="button"
            variant="outline"
          >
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
              // from md up the margin cancels the phrase's own width in the column: the column stays the button's, so
              // the footer's gap-3 is the distance to "Cancelar", and the phrase grows to the left, right edges
              // aligned (it must fit in 20rem plus the button)
              <p
                className={cn(
                  SUPPORT_CLASS,
                  "md:-ms-80 md:w-max md:whitespace-nowrap"
                )}
                id={IMPORT_PREVIEW_REASON_ID}
              >
                Escolha um arquivo primeiro.
              </p>
            ) : null}
          </div>
        </>
      }
      offline={offline}
    >
      {top}
      <div className="grid gap-1">
        <p>{copy.intro}</p>
        <p className={SUPPORT_CLASS} id={FILE_HINT_ID}>
          CSV, até {IMPORT_MAX_ROWS} linhas e {IMPORT_MAX_MEGABYTES} MB.{" "}
          {copy.fileUse}
        </p>
        {copy.notes}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <Button
          aria-describedby={`${FILE_NAME_ID} ${FILE_HINT_ID}`}
          id={IMPORT_PICK_BUTTON_ID}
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
            {copy.howTo}
          </CollapsiblePanel>
        </Collapsible>
      </div>
    </StepFrame>
  );
}
