import { Fragment, useCallback } from "react";
import { formatQuantity } from "@/lib/format";
import { FieldError } from "@/ui/field";
import { Figure } from "@/ui/figure";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { QuantityStepper } from "./sale-fields";
import {
  type ReturnDraft,
  type ReturnDraftErrors,
  type ReturnLineDraft,
  type ReturnTableRow,
  restockedSteps,
  returnedSteps,
  returnReadings,
} from "./sale-return-model";

const RETURNED_FIELD = "Devolver agora";
const RESTOCKED_FIELD = "Volta ao estoque";

interface ReturnRowProps {
  draft: ReturnLineDraft | undefined;
  errors: { restocked?: string; returned?: string } | undefined;
  onRestocked: (position: number, text: string) => void;
  onReturned: (position: number, text: string) => void;
  row: ReturnTableRow;
}

function ReturnReadings({ row }: { row: ReturnTableRow }) {
  const readings = returnReadings(row);
  return (
    <p className={SUPPORT_CLASS}>
      {readings.map((reading, index) => (
        <Fragment key={reading.label}>
          {index === 0 ? null : " · "}
          {reading.label} <Figure>{formatQuantity(reading.value)}</Figure>
        </Fragment>
      ))}
    </p>
  );
}

function ReturnRow({
  draft,
  errors,
  onRestocked,
  onReturned,
  row,
}: ReturnRowProps) {
  const handleReturned = useCallback(
    (text: string) => onReturned(row.position, text),
    [onReturned, row.position]
  );
  const handleRestocked = useCallback(
    (text: string) => onRestocked(row.position, text),
    [onRestocked, row.position]
  );
  const prefix = `sale-return-${row.position}`;
  const returnedSteppable = draft
    ? returnedSteps(draft.returned, row.available)
    : null;
  const restockedSteppable = draft
    ? restockedSteps(draft.restocked, draft.returned)
    : null;
  return (
    <li className="grid @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-start gap-3 @xl:gap-x-6 border-b py-3 first:pt-0 last:border-b-0 last:pb-0">
      <div className="grid min-w-0 content-start gap-0.5">
        <p className={NAME_CLASS}>{row.label}</p>
        <ReturnReadings row={row} />
      </div>
      {draft && returnedSteppable && restockedSteppable ? (
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <QuantityStepper
            accessibleName={`${RETURNED_FIELD}: ${row.label} (até ${formatQuantity(row.available)})`}
            error={errors?.returned}
            field={RETURNED_FIELD}
            id={`${prefix}-returned`}
            label={RETURNED_FIELD}
            less={returnedSteppable.less}
            more={returnedSteppable.more}
            onChange={handleReturned}
            subject={row.label}
            value={draft.returned}
          />
          <QuantityStepper
            accessibleName={`${RESTOCKED_FIELD}: ${row.label}`}
            error={errors?.restocked}
            field={RESTOCKED_FIELD}
            id={`${prefix}-restocked`}
            label={RESTOCKED_FIELD}
            less={restockedSteppable.less}
            more={restockedSteppable.more}
            onChange={handleRestocked}
            subject={row.label}
            value={draft.restocked}
          />
        </div>
      ) : null}
    </li>
  );
}

interface ReturnTableProps {
  draft: ReturnDraft;
  errors: ReturnDraftErrors;
  onRestocked: (position: number, text: string) => void;
  onReturned: (position: number, text: string) => void;
  rows: readonly ReturnTableRow[];
}

/**
 * One row per item: its name with one line of readings, and the two fields the person fills in, "Devolver agora" and
 * "Volta ao estoque", each on a stepper. From 36 rem of the dialog's body the fields sit at the right edge, beside the
 * name; below that they go under it. The list measures its own box (`@container`), not the window.
 */
export function ReturnTable({
  draft,
  errors,
  onRestocked,
  onReturned,
  rows,
}: ReturnTableProps) {
  return (
    <div className="@container grid gap-2">
      <ul
        aria-label="Itens da venda e quantidades para devolver"
        className="grid"
      >
        {rows.map((row) => (
          <ReturnRow
            draft={draft.lines.find((line) => line.position === row.position)}
            errors={errors.lines[row.position]}
            key={row.position}
            onRestocked={onRestocked}
            onReturned={onReturned}
            row={row}
          />
        ))}
      </ul>
      <FieldError>{errors.items}</FieldError>
    </div>
  );
}
