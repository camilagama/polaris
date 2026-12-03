import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import PackagePlusIcon from "lucide-react/dist/esm/icons/package-plus";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Badge } from "@/ui/badge";
import { Block } from "@/ui/block";
import { Button, buttonVariants } from "@/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/ui/collapsible";
import { FieldError } from "@/ui/field";
import { MoneyText } from "@/ui/hidden-values";
import { LabeledValue } from "@/ui/labeled-value";
import { Money } from "@/ui/money";
import { H2_CLASS } from "@/ui/title-class";
import { stockEntryHref } from "../inventory/stock-entry-link";
import { focusLater } from "../lib/focus";
import {
  type FeeLine,
  type FeePreview,
  formFieldKeys,
  isSubmitting,
  type SaleEvaluation,
  type SaleSummary,
  type SplitEvaluation,
  type SubmissionState,
  submitButtonLabel,
} from "./sale-form-model";
import type { SplitBalance } from "./sale-split-model";

/* -------------------------------------------------------------------------- */
/* Receipt pieces (DESIGN.md v5.1: the summary is a receipt)                  */
/* -------------------------------------------------------------------------- */

/** An unknown cost or fee: explicit text, italic, dashed border, warning color. Never zero. */
function Unknown({ children }: { children: ReactNode }) {
  return (
    <Badge
      className="inline overflow-visible whitespace-normal rounded-sm border-warning/60 border-dashed bg-transparent px-1.5 py-px italic leading-4"
      variant="warning"
    >
      {children}
    </Badge>
  );
}

/** A row of the receipt: label, dotted leader, value. A `<div>` with `<dt>` and `<dd>` inside a `<dl>`. */
export function LeaderRow({
  label,
  mono = false,
  tone = "normal",
  value,
}: {
  label: string;
  /** The value in Geist Mono (the receipt of the confirmed sale): wider than Geist, so the leader gives up its minimum to the value. */
  mono?: boolean;
  tone?: "discount" | "normal" | "total";
  value: ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <dt
        className={cn(
          "flex min-w-0 flex-1 items-baseline gap-2 after:flex-1 after:-translate-y-0.75 after:border-input after:border-b after:border-dotted after:content-['']",
          mono ? "after:min-w-0" : "after:min-w-4"
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          "text-right font-medium tabular-nums",
          mono && "font-mono",
          tone === "discount" && "text-warning"
        )}
      >
        {value}
      </dd>
    </div>
  );
}

/** The perforation before the total. */
export function Perforation({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative h-0 overflow-x-clip border-input border-t border-dashed before:absolute before:-top-2 before:-left-2 before:size-4 before:rounded-full before:bg-background before:ring-1 before:ring-foreground/[0.08] after:absolute after:-top-2 after:-right-2 after:size-4 after:rounded-full after:bg-background after:ring-1 after:ring-foreground/[0.08]",
        className
      )}
      data-receipt-perforation=""
    />
  );
}

export function FeeValue({ line }: { line: FeeLine }) {
  if (line.tone === "unknown") {
    return <Unknown>{line.text}</Unknown>;
  }
  if (line.breakdown) {
    return (
      <span className="grid">
        <span>
          <MoneyText text={line.breakdown.amount} />
        </span>
        <span className="font-normal text-muted-foreground text-support">
          <MoneyText inline text={line.breakdown.formula} />
        </span>
      </span>
    );
  }
  return (
    <span
      className={cn(line.tone === "not_applicable" && "text-muted-foreground")}
    >
      <MoneyText text={line.text} />
    </span>
  );
}

/** The amount fields of the parts: the live texts wait until the focus leaves them, so typing is not read out. */
const SPLIT_AMOUNT_ID = /^sale-part-[12]-amount$/;

/**
 * The text a live region reads: it follows `text`, but while the person types in an amount of a part it waits for the
 * focus to leave the field, so a screen reader hears each change once and not at every key.
 */
export function useSettledText(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const typing = SPLIT_AMOUNT_ID.test(document.activeElement?.id ?? "");
    if (!typing) {
      setSettled(text);
      return;
    }
    const settle = () => setSettled(text);
    document.addEventListener("focusout", settle, { once: true });
    return () => document.removeEventListener("focusout", settle);
  }, [text]);
  return settled;
}

const UNKNOWN_SETTLEMENT = "prazo desconhecido";

function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return <LabeledValue label={label}>{value}</LabeledValue>;
}

/**
 * The preview changes when the payment profile (or any value) does, and the person at the screen reader would not
 * hear it: its values sit in a live region that is in the tree before the content changes (P-4), like the total.
 */
export function FeePreviewDetails({ preview }: { preview: FeePreview | null }) {
  const detailed = preview !== null && !preview.withoutProfile;
  return (
    <section
      aria-labelledby={detailed ? "sale-preview-title" : undefined}
      className="grid gap-2"
    >
      {detailed ? (
        <>
          <h3 className={H2_CLASS} id="sale-preview-title">
            Prévia de taxas e prazo
          </h3>
          <p className="text-muted-foreground text-support">
            O servidor recalcula ao confirmar.
          </p>
        </>
      ) : null}
      <div aria-atomic="true" aria-live="polite" className="grid">
        {preview?.withoutProfile ? (
          <p className="text-muted-foreground text-support">
            Sem perfil: taxas e prazo desconhecidos.
          </p>
        ) : null}
        {preview && !preview.withoutProfile ? (
          <dl className="grid gap-2 text-support">
            <DetailRow
              label="Perfil de pagamento"
              value={preview.profileText}
            />
            <DetailRow
              label="Regra"
              value={
                preview.ruleMatched ? (
                  preview.ruleText
                ) : (
                  <Unknown>{preview.ruleText}</Unknown>
                )
              }
            />
            <DetailRow
              label="Taxa de processamento"
              value={<FeeValue line={preview.processing} />}
            />
            <DetailRow
              label="Antecipação"
              value={<FeeValue line={preview.anticipation} />}
            />
            <DetailRow
              label="Prazo"
              value={
                preview.settlementText.startsWith(UNKNOWN_SETTLEMENT) ? (
                  <Unknown>{preview.settlementText}</Unknown>
                ) : (
                  preview.settlementText
                )
              }
            />
          </dl>
        ) : null}
      </div>
    </section>
  );
}

/** The visible value has no "prazo" (the row label carries it); the spoken sentence has no label, so it says it. */
function spokenSettlement(text: string): string {
  return text.startsWith(UNKNOWN_SETTLEMENT) ? text : `prazo ${text}`;
}

/** What the live region of the parts reads once the person leaves an amount: each part's fee and term, then the sum. */
export function partsSentence(split: SplitEvaluation): string {
  const parts = split.partPreviews.map((preview, index) =>
    preview === null
      ? null
      : `Parte ${index + 1}: taxa ${preview.processing.text}, ${spokenSettlement(preview.settlementText)}.`
  );
  const total =
    split.feesTotal === null
      ? null
      : `Taxas das duas partes: ${split.feesTotal.text}.`;
  return [...parts, total].filter(Boolean).join(" ");
}

/**
 * The summary of a sale paid in two parts: one line per part (short name and amount, with who installs a card under
 * it), the fees of both parts added up (unknown when either is), and the profile, fees and term of each part closed
 * behind "Ver taxas e prazo". Typing in an amount changes these values at every key; the live region reads them once
 * the focus leaves the field.
 */
function SplitPaymentDetails({ split }: { split: SplitEvaluation }) {
  const announced = useSettledText(partsSentence(split));
  const [feesOpen, setFeesOpen] = useState(false);
  const detailed = split.partPreviews.some((preview) => preview !== null);
  return (
    <section aria-labelledby="sale-parts-title" className="grid gap-3">
      <h3 className={H2_CLASS} id="sale-parts-title">
        Pagamento em 2 partes
      </h3>
      {split.parts.map((part, index) => {
        const ordinal = index + 1;
        return (
          <div className="grid gap-0.5" key={ordinal}>
            {/* the name wraps inside its own column (basis + grow) so the amount stays on its first line; the basis is small because rem grows with the browser font: a 10 rem basis plus the amount does not fit 320 px at a 20 px font, so a short name would send the amount to the second line */}
            <dl className="grid">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <dt className="min-w-0 flex-1 basis-24 font-medium">
                  Parte {ordinal} · {part.title}
                </dt>
                <dd className="ms-auto text-right font-medium">
                  {part.amountText === null ? (
                    "—"
                  ) : (
                    <MoneyText text={part.amountText} />
                  )}
                </dd>
              </div>
            </dl>
            {part.support === null ? null : (
              <p className="text-muted-foreground text-support">
                {part.support}
              </p>
            )}
          </div>
        );
      })}
      <Collapsible onOpenChange={setFeesOpen} open={feesOpen}>
        <div className="grid gap-1">
          {split.feesTotal === null ? null : (
            <dl className="grid text-support">
              <DetailRow
                label="Taxas das duas partes"
                value={<FeeValue line={split.feesTotal} />}
              />
            </dl>
          )}
          {detailed ? (
            <CollapsibleTrigger
              render={
                <Button
                  className="justify-self-start"
                  size="sm"
                  type="button"
                  variant="ghost"
                />
              }
            >
              {feesOpen ? "Fechar taxas e prazo" : "Ver taxas e prazo"}
            </CollapsibleTrigger>
          ) : null}
        </div>
        <CollapsiblePanel className="grid gap-3 pt-2">
          {split.partPreviews.map((preview, index) =>
            preview === null ? null : (
              <PartFeeDetails
                key={index + 1}
                ordinal={index + 1}
                preview={preview}
              />
            )
          )}
        </CollapsiblePanel>
      </Collapsible>
      <p className="text-muted-foreground text-support">
        O servidor recalcula ao confirmar.
      </p>
      <p aria-atomic="true" aria-live="polite" className="sr-only">
        {announced}
      </p>
    </section>
  );
}

/** The profile, fees and term of one part, shown only when the person opens "Ver taxas e prazo". */
function PartFeeDetails({
  ordinal,
  preview,
}: {
  ordinal: number;
  preview: FeePreview;
}) {
  return (
    <div className="grid gap-1">
      <h4 className="font-medium text-support">Parte {ordinal}</h4>
      <dl className="grid gap-1 text-support">
        <DetailRow label="Perfil de pagamento" value={preview.profileText} />
        <DetailRow
          label="Taxa de processamento"
          value={<FeeValue line={preview.processing} />}
        />
        {preview.anticipation.tone === "not_applicable" ? null : (
          <DetailRow
            label="Antecipação"
            value={<FeeValue line={preview.anticipation} />}
          />
        )}
        <DetailRow
          label="Prazo"
          value={
            preview.settlementText.startsWith(UNKNOWN_SETTLEMENT) ? (
              <Unknown>{preview.settlementText}</Unknown>
            ) : (
              preview.settlementText
            )
          }
        />
      </dl>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Failure                                                                    */
/* -------------------------------------------------------------------------- */

interface FailureNoticeProps {
  onDiscardCancel: () => void;
  onDiscardConfirm: () => void;
  onDiscardRequest: () => void;
  /** Keeps a locked sale on this device as the same sale (only when it can carry it). */
  onKeepOnDevice: (() => void) | undefined;
  onRefresh: () => void;
  submission: SubmissionState;
}

/** Shows a failed or locked submission and the actions allowed for it. */
function FailureNotice({
  onDiscardCancel,
  onDiscardConfirm,
  onDiscardRequest,
  onKeepOnDevice,
  onRefresh,
  submission,
}: FailureNoticeProps) {
  if (submission.phase === "failed") {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon aria-hidden="true" />
        <AlertDescription className="grid min-w-0 justify-items-start gap-2">
          <p className="mb-0!">{submission.failure.message}</p>
          {submission.failure.entry === null ? null : (
            <a
              className={cn(
                buttonVariants({ size: "sm", variant: "outline" }),
                "h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left"
              )}
              href={stockEntryHref(
                submission.failure.entry.variantId,
                submission.failure.entry.missing
              )}
            >
              <PackagePlusIcon aria-hidden="true" data-icon="inline-start" />
              Dar entrada no estoque
              <span className="sr-only">
                {" "}
                de {submission.failure.entry.label}
              </span>
            </a>
          )}
          {submission.failure.refreshData ? (
            <Button
              className="h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left"
              onClick={onRefresh}
              size="sm"
              type="button"
              variant="outline"
            >
              Atualizar e revisar a venda
            </Button>
          ) : null}
        </AlertDescription>
      </Alert>
    );
  }
  if (submission.phase !== "locked") {
    return null;
  }
  return (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription className="grid min-w-0 justify-items-start gap-2 [&_p]:mb-0!">
        <p>{submission.failure.message}</p>
        {submission.confirmingDiscard ? (
          <>
            <p>
              <strong>Esta venda pode já ter sido registrada.</strong> Se você
              descartá-la e digitar a venda de novo, ela pode ficar duplicada.
              Descarte só se tiver verificado que ela não foi registrada.
            </p>
            <div className="flex min-w-0 flex-wrap gap-2">
              <Button
                className="h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left"
                onClick={onDiscardConfirm}
                size="sm"
                type="button"
                variant="destructive"
              >
                Descartar venda
              </Button>
              <Button
                className="h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left"
                onClick={onDiscardCancel}
                size="sm"
                type="button"
                variant="outline"
              >
                Manter venda
              </Button>
            </div>
          </>
        ) : (
          <>
            {onKeepOnDevice ? (
              <>
                <p className="text-foreground">
                  Sem resposta do servidor, a venda pode ser guardada neste
                  aparelho como a mesma venda: se o servidor já a registrou, ele
                  a reconhece quando o aparelho enviar e nada é duplicado.
                </p>
                <Button
                  className="h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left"
                  onClick={onKeepOnDevice}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Guardar esta venda neste aparelho
                </Button>
              </>
            ) : null}
            {/* the safe button is the submit button below (the bar in one column): it comes first, the discard last */}
            <p className="text-foreground">
              Para repetir a mesma venda, toque em “Tentar novamente (seguro)”,
              abaixo. Repetir é seguro.
            </p>
            <Button
              className="h-auto min-h-ctl-sm max-w-full whitespace-normal py-1.5 text-left"
              onClick={onDiscardRequest}
              size="sm"
              type="button"
              variant="outline"
            >
              Descartar e começar outra venda
            </Button>
          </>
        )}
      </AlertDescription>
    </Alert>
  );
}

/* -------------------------------------------------------------------------- */
/* Summary                                                                    */
/* -------------------------------------------------------------------------- */

const EMPTY_SALE_NOTE_ID = "sale-empty-note";
const emptySaleNote = "Escolha um item para poder confirmar a venda.";
const offlineNote = "Fica guardada aqui e vai quando a conexão voltar.";
const onlineNote = "Vale depois que o servidor confirmar.";

function saleNote(empty: boolean, offline: boolean): string {
  if (empty) {
    return emptySaleNote;
  }
  return offline ? offlineNote : onlineNote;
}

interface SummaryPanelProps {
  /** No line has a variant chosen yet: there is nothing to confirm. */
  empty?: boolean;
  errors: Record<string, string>;
  evaluation: SaleEvaluation;
  offline: boolean;
  onDiscardCancel: () => void;
  onDiscardConfirm: () => void;
  onDiscardRequest: () => void;
  onKeepOnDevice: (() => void) | undefined;
  onRefresh: () => void;
  showRequired: boolean;
  submission: SubmissionState;
  summary: SaleSummary | null;
}

export function SummaryPanel({
  empty = false,
  errors,
  evaluation,
  offline,
  onDiscardCancel,
  onDiscardConfirm,
  onDiscardRequest,
  onKeepOnDevice,
  onRefresh,
  showRequired,
  submission,
  summary,
}: SummaryPanelProps) {
  const errorCount = Object.keys(errors).length;
  const failureRef = useRef<HTMLDivElement>(null);
  const failed = submission.phase === "failed" || submission.phase === "locked";
  useEffect(() => {
    // In one column the notice sits far above the bar that was tapped: bring it to the person, unless something
    // else took the focus meanwhile (the session notice of a 401, a field).
    if (!failed) {
      return;
    }
    focusLater(() => {
      const active = document.activeElement;
      if (
        active === document.body ||
        active?.getAttribute("type") === "submit"
      ) {
        failureRef.current?.focus();
      }
    });
  }, [failed]);
  const note = saleNote(empty, offline);
  const rows = summary?.rows.filter((row) => row.tone !== "total") ?? [];
  const total = summary?.rows.find((row) => row.tone === "total");
  return (
    <div className="@[44rem]/sale:sticky @[44rem]/sale:top-4 min-w-0 @[44rem]/sale:self-start">
      <Block headingId="sale-summary-title" title="Resumo" variant="plain">
        <div className="grid gap-3">
          {summary ? (
            <dl className="grid gap-2">
              {rows.map((row) => (
                <LeaderRow
                  key={row.key}
                  label={row.label}
                  tone={row.tone}
                  value={<MoneyText text={row.value} />}
                />
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground text-support">
              Os totais aparecem quando itens e ajustes estiverem válidos.
            </p>
          )}
          <FieldError>{errors[formFieldKeys.totals]}</FieldError>
          {/* only what was chosen: a typed date, the method, the profile (with the preview, its first line) */}
          <dl className="grid gap-2 text-support empty:hidden">
            {evaluation.occurredAtOverride === null ? null : (
              <DetailRow
                label="Data e hora da venda"
                value={evaluation.dateText}
              />
            )}
            {evaluation.methodChosen && !evaluation.split ? (
              <DetailRow label="Pagamento" value={evaluation.methodText} />
            ) : null}
            {evaluation.feePreview ||
            !evaluation.profileChosen ||
            evaluation.split ? null : (
              <DetailRow
                label="Perfil de pagamento"
                value={evaluation.profileText}
              />
            )}
          </dl>
          {evaluation.split ? (
            <SplitPaymentDetails split={evaluation.split} />
          ) : (
            <FeePreviewDetails preview={evaluation.feePreview} />
          )}
        </div>
        {total ? (
          <>
            <Perforation className="-mx-(--card-spacing)" />
            <dl aria-atomic="true" aria-live="polite">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="font-medium text-muted-foreground text-support">
                  {total.label}
                </dt>
                <dd>
                  <Money
                    className="font-semibold"
                    size="lg"
                    text={total.value}
                  />
                </dd>
              </div>
            </dl>
          </>
        ) : null}
        <div className="-mx-(--card-spacing) grid gap-3 border-border border-t px-(--card-spacing) pt-(--card-spacing)">
          {showRequired && errorCount > 0 ? (
            <Alert variant="destructive">
              <CircleAlertIcon aria-hidden="true" />
              <AlertDescription>
                Corrija {errorCount} {errorCount === 1 ? "campo" : "campos"}{" "}
                antes de confirmar a venda.
              </AlertDescription>
            </Alert>
          ) : null}
          <div
            className="focus-ring grid rounded-lg empty:hidden"
            ref={failureRef}
            tabIndex={-1}
          >
            <FailureNotice
              onDiscardCancel={onDiscardCancel}
              onDiscardConfirm={onDiscardConfirm}
              onDiscardRequest={onDiscardRequest}
              onKeepOnDevice={onKeepOnDevice}
              onRefresh={onRefresh}
              submission={submission}
            />
          </div>
          {/* in one column the button lives in the bar fixed at the bottom (SubmitBar) */}
          <Button
            aria-busy={isSubmitting(submission) || undefined}
            aria-describedby={empty ? EMPTY_SALE_NOTE_ID : undefined}
            aria-disabled={empty || undefined}
            className="@[44rem]/sale:inline-flex hidden w-full"
            disabled={isSubmitting(submission)}
            size="xl"
            type="submit"
          >
            {submitButtonLabel(submission, offline)}
          </Button>
          <p
            className="text-muted-foreground text-support"
            id={empty ? EMPTY_SALE_NOTE_ID : undefined}
          >
            {note}
          </p>
        </div>
      </Block>
    </div>
  );
}

interface SubmitBarProps {
  /** The state of the parts of a split sale: "Falta R$ X" or "Passou R$ X" under the total while they do not close it. */
  balance: SplitBalance | null;
  /** No line has a variant chosen yet: the bar comes with the first item, so there is none to draw. */
  empty?: boolean;
  offline: boolean;
  submission: SubmissionState;
  summary: SaleSummary | null;
}

/**
 * The total and the button at the bottom of the screen in one column (the sale container under 44 rem). It is sticky
 * inside the form, not fixed to the window: it never covers a field of the form with the keyboard open, and it rests at
 * the end of the form. Its background is opaque (U-19): a translucent one let an error behind it show through and read
 * as noise; what takes the focus inside the form keeps a `scroll-margin-bottom` for it (styles/index.css), so a
 * focused field or error scrolls above it.
 */
export function SubmitBar({
  balance,
  empty = false,
  offline,
  submission,
  summary,
}: SubmitBarProps) {
  if (empty) {
    return null;
  }
  return (
    <div
      className="sticky bottom-[var(--app-bottom-bar,0rem)] z-10 grid @[44rem]/sale:hidden gap-1 border-border border-t bg-background py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      data-submit-bar=""
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="grid min-w-0 shrink-0">
          <span className="font-medium text-muted-foreground text-support">
            Total devido
          </span>
          {summary ? (
            <Money
              className="font-semibold"
              size="md"
              split
              text={
                summary.rows.find((row) => row.tone === "total")?.value ?? ""
              }
            />
          ) : (
            <span className="text-muted-foreground text-support">—</span>
          )}
        </div>
        <Button
          aria-busy={isSubmitting(submission) || undefined}
          className="ml-auto h-auto min-h-ctl-xl min-w-0 shrink whitespace-normal py-1.5"
          disabled={isSubmitting(submission)}
          size="xl"
          type="submit"
        >
          {submitButtonLabel(submission, offline)}
        </Button>
      </div>
      {/* a line of its own: a long difference wraps instead of widening the bar */}
      {balance === null || balance.kind === "closed" ? null : (
        <p
          className="flex min-w-0 items-start gap-1 font-medium text-support text-warning"
          data-split-bar-balance=""
        >
          <CircleAlertIcon
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          <span className="[overflow-wrap:anywhere]">{balance.text}</span>
        </p>
      )}
    </div>
  );
}
