import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { type ReactNode, type Ref, useMemo, useState } from "react";
import { FILE_ROWS_LABEL } from "@/lib/import-stop-text";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useStepClicks } from "@/ui/use-step-clicks";
import { LimitHelp } from "../../subscription/limit-help";
import type { LimitHelpView } from "../../subscription/limit-help-model";
import { IMPORT_OFFLINE_ID, StepFrame } from "./import-frame";
import {
  hasOpeningStock,
  headerNotes,
  type ImportPlan,
  importButtonLabel,
  importDurationText,
  noCategoryText,
  nothingToImportText,
  overLimitText,
  previewCounts,
  previewTableRows,
  type RowSituation,
  SITUATION_LABELS,
  splitAdviceText,
  type TableRow,
} from "./import-model";
import {
  ImportRowsTable,
  type ImportTableRow,
  type RowMarkTone,
} from "./import-rows-table";

const NOTHING_TO_IMPORT_ID = "product-import-nothing";

const TONES: Record<RowSituation, RowMarkTone> = {
  enters: "entered",
  error: "problem",
  exists: "left_out",
  no_category: "warning",
  over_limit: "left_out",
};

type Filter = "all" | "error" | "exists" | "no_category" | "over_limit";

const FILTERS: ReadonlyArray<readonly [Filter, string]> = [
  ["all", "Todas"],
  ["error", "Com erro"],
  ["exists", "Já existem"],
  ["no_category", "Sem categoria"],
  ["over_limit", "Fora do limite"],
];

function tableRow(row: TableRow): ImportTableRow {
  return {
    label: SITUATION_LABELS[row.situation],
    name: row.name,
    reason: row.reason,
    rowNumber: row.rowNumber,
    tone: TONES[row.situation],
  };
}

/** The filters with rows, and the first one with a problem to start on (the rows that need a look first). */
function filtersOf(rows: readonly TableRow[]) {
  const counts = new Map<Filter, number>([["all", rows.length]]);
  for (const row of rows) {
    if (row.situation !== "enters") {
      counts.set(row.situation, (counts.get(row.situation) ?? 0) + 1);
    }
  }
  const shown = FILTERS.filter(([filter]) => (counts.get(filter) ?? 0) > 0);
  const first = shown.find(([filter]) => filter !== "all")?.[0] ?? "all";
  return { counts, first, shown };
}

interface ImportPreviewStepProps {
  bodyRef: Ref<HTMLDivElement>;
  limitHelp: LimitHelpView | null;
  offline: ReactNode;
  onBack: () => void;
  onConfirm: () => void;
  online: boolean;
  plan: ImportPlan;
}

/** Step 2: what enters, what does not and why, before anything is written (AC-3); the plan's room (AC-6). */
export function ImportPreviewStep({
  bodyRef,
  limitHelp,
  onBack,
  onConfirm,
  offline,
  online,
  plan,
}: ImportPreviewStepProps) {
  const rows = useMemo(() => previewTableRows(plan), [plan]);
  const { counts, first, shown } = useMemo(() => filtersOf(rows), [rows]);
  const [filter, setFilter] = useState<Filter>(first);
  const { onPurpose } = useStepClicks({ newStep: true });
  const selected = FILTERS.find(([value]) => value === filter)?.[1] ?? "";
  const limit = overLimitText(plan);
  const noCategory = noCategoryText(plan);
  const notes = headerNotes(plan);
  const count = plan.toSend.length;
  const off = count === 0 || !online;
  let offReason: string | undefined;
  if (!online) {
    offReason = IMPORT_OFFLINE_ID;
  } else if (count === 0) {
    offReason = NOTHING_TO_IMPORT_ID;
  }
  const [total, ...groups] = previewCounts(plan);
  const splitAdvice = splitAdviceText(count);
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
            {importButtonLabel(count)}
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
        <p className="text-muted-foreground" id={NOTHING_TO_IMPORT_ID}>
          {nothingToImportText(plan)}
        </p>
      ) : (
        <p className={SUPPORT_CLASS}>{importDurationText(count)}</p>
      )}
      {splitAdvice ? (
        <ResultAlert tone="warning">{splitAdvice}</ResultAlert>
      ) : null}
      {limit ? (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>
            {limit}
            <LimitHelp help={limitHelp} />
          </AlertDescription>
        </Alert>
      ) : null}
      {hasOpeningStock(plan.toSend) ? (
        <p className={SUPPORT_CLASS}>
          O estoque informado é de abertura, com a data de hoje. Linha com
          quantidade e sem custo entra com custo desconhecido.
        </p>
      ) : null}
      {noCategory ? <p className={SUPPORT_CLASS}>{noCategory}</p> : null}
      {notes.length > 0 ? (
        <ul className={cn(SUPPORT_CLASS, "grid gap-0.5")}>
          {notes.map((note, index) => (
            // two columns of the same name say the same note: the place in the list tells them apart
            <li key={`${index}:${note}`}>{note}</li>
          ))}
        </ul>
      ) : null}
      <SegmentedFilter
        label={FILE_ROWS_LABEL}
        onSelect={setFilter}
        options={shown.map(
          ([value, label]) =>
            [value, `${label} (${counts.get(value) ?? 0})`] as const
        )}
        surface="popover"
        value={filter}
      />
      <ImportRowsTable
        key={filter}
        caption={`${FILE_ROWS_LABEL}: ${selected}`}
        markHeader="Situação"
        rows={rows
          .filter((row) => filter === "all" || row.situation === filter)
          .map(tableRow)}
      />
    </StepFrame>
  );
}
