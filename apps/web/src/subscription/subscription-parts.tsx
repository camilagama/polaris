import type { BillingPlanView } from "@polaris/contracts";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { type FocusEventHandler, type ReactNode, useCallback } from "react";
import { formatQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { BlockSentenceSkeleton, BlockSkeleton } from "@/ui/block-skeleton";
import { MoneyText } from "@/ui/hidden-values";
import { Progress } from "@/ui/progress";
import { RetryButton } from "@/ui/retry-button";
import { MeterRowSkeleton } from "@/ui/skeleton";
import { H2_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import {
  keptLine,
  offerCycles,
  offerMethods,
  type PlanHeadline,
  paymentLines,
  type Refusal,
  refundPendingNotice,
  refundRuleLine,
  resubscribeLine,
  SUPPLIER_LINE,
  splitSupplierTaxId,
  type UsageRow,
  usageRows,
} from "./subscription-model";

/** The id of the title of the offer block, which the sale line of the plan above brings into view. */
export const OFFER_TITLE_ID = "subscription-offer-title";

/* A label longer than the card at a large browser font breaks into lines instead of widening the card. */
export const WRAPS = "h-auto min-h-ctl-md whitespace-normal py-1.5";

/* The main action of the tab: the same wrapping, with the floor of the `xl` size (36 with a mouse, 44 with touch). */
export const WRAPS_XL = "h-auto min-h-ctl-xl whitespace-normal py-1.5";

/** The id of the title of the Pix Automático block, where the focus goes when the code is made. */
export const PIX_TITLE_ID = "subscription-pix-title";

/**
 * Whether all of the element is in what is seen of the page: below the header of the app and above its bar of
 * destinations, which both sit over the page (from 760 px the bar is not drawn and measures nothing).
 */
function isWholeInView(element: Element): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  const header = document.querySelector("[data-app-header]");
  const bar = document
    .querySelector("[data-bottom-bar]")
    ?.getBoundingClientRect();
  return (
    top >= (header?.getBoundingClientRect().bottom ?? 0) &&
    bottom <= (bar && bar.height > 0 ? bar.top : window.innerHeight)
  );
}

/**
 * Sends the focus to a heading of the screen. A heading is no stop of the keyboard: it takes the focus for this one move,
 * and gives the tabindex back when the focus leaves (one that already has a tabindex keeps it). Answers whether the
 * heading was there.
 */
export function focusHeading(
  id: string,
  options: { scroll: boolean | "if-hidden" }
): boolean {
  const title = document.getElementById(id);
  if (!title) {
    return false;
  }
  const hadTabIndex = title.hasAttribute("tabindex");
  if (!hadTabIndex) {
    title.setAttribute("tabindex", "-1");
    title.addEventListener("blur", () => title.removeAttribute("tabindex"), {
      once: true,
    });
  }
  const scrolls =
    options.scroll === "if-hidden" ? !isWholeInView(title) : options.scroll;
  if (scrolls) {
    title.scrollIntoView({ block: "start" });
  }
  title.focus({ preventScroll: !scrolls });
  return true;
}

function limitStatus(row: UsageRow): string | null {
  if (row.over) {
    return "acima do limite";
  }
  return row.limit !== null && row.used === row.limit ? "no limite" : null;
}

function UsageLine({ row }: { row: UsageRow }) {
  const used =
    row.limit === null
      ? formatQuantity(row.used)
      : `${formatQuantity(row.used)} de ${formatQuantity(row.limit)}`;
  const status = limitStatus(row);
  const summary = `${row.label}: ${used}${status ? `, ${status}` : ""}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:grid sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_9rem]">
      <p className="m-0 font-medium text-muted-foreground text-sm sm:col-start-1 sm:row-start-1">
        {row.label}
      </p>
      <p className="m-0 ml-auto flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-muted-foreground text-sm sm:col-start-3 sm:row-start-1 sm:ml-0">
        <span>
          <span className="font-semibold text-foreground">
            {formatQuantity(row.used)}
          </span>
          {row.limit === null ? null : ` de ${formatQuantity(row.limit)}`}
        </span>
        {status ? (
          <Badge className="order-first" variant="warning">
            {status}
          </Badge>
        ) : null}
      </p>
      {row.limit === null ? null : (
        <Progress
          aria-label={summary}
          className="basis-full sm:col-start-2 sm:row-start-1"
          max={Math.max(row.limit, 1)}
          value={Math.min(row.used, Math.max(row.limit, 1))}
        />
      )}
    </div>
  );
}

/** The plan in force: the state's title and line, the use of each limit, how it pays and what the store keeps. */
export function PlanCard({
  children,
  headline,
  pendingAction,
  plan,
  refundAwaited = false,
}: {
  /** What only some states have (the waiting for the provider), under the plan. */
  children?: ReactNode;
  headline: PlanHeadline;
  /** What the notice of a refund not done offers (AS-42: "Tentar o reembolso de novo"). */
  pendingAction?: ReactNode;
  plan: BillingPlanView;
  /** The refund the provider took and whose fact has not come: not said as a refund not done. */
  refundAwaited?: boolean;
}) {
  const payment = paymentLines(plan);
  const resubscribe = resubscribeLine(plan);
  const kept = keptLine(plan.kept);
  const pending = refundAwaited ? null : refundPendingNotice(plan);
  const showUsage = plan.state !== "trial_setup";
  const intro = headline.badge || headline.support;
  return (
    <Block aria-labelledby="subscription-plan-title">
      <BlockHeader id="subscription-plan-title" title={headline.title} />
      <BlockPanel>
        {intro ? (
          <div className="grid justify-items-start gap-1">
            {headline.badge ? (
              <Badge variant={headline.badge.tone}>{headline.badge.text}</Badge>
            ) : null}
            {headline.support ? (
              <p className={cn("m-0", SUPPORT_CLASS)}>
                <MoneyText inline text={headline.support} />
              </p>
            ) : null}
          </div>
        ) : null}
        {showUsage ? (
          <div className="grid gap-3" data-usage-lines="">
            {usageRows(plan).map((row) => (
              <UsageLine key={row.id} row={row} />
            ))}
          </div>
        ) : null}
        {pending ? (
          <Alert variant="warning">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>{pending.title}</AlertTitle>
            <AlertDescription stacked>
              {pending.description}
              {pendingAction}
            </AlertDescription>
          </Alert>
        ) : null}
        {payment ? (
          <div className="grid gap-2 border-t pt-(--card-spacing)">
            <h3 className={cn("m-0", H2_CLASS)}>Pagamento</h3>
            <dl className="m-0 grid gap-x-6 gap-y-2 sm:grid-cols-3">
              {payment.map((line) => (
                <div className="grid gap-0.5" key={line.label}>
                  <dt className={SUPPORT_CLASS}>{line.label}</dt>
                  <dd className="m-0 font-medium tabular-nums">
                    <MoneyText text={line.value} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
        {resubscribe || kept ? (
          <div className="grid gap-1">
            {resubscribe ? (
              <p className={cn("m-0", SUPPORT_CLASS)}>{resubscribe}</p>
            ) : null}
            {kept ? (
              <p className={cn("m-0", SUPPORT_CLASS, "text-pretty")}>{kept}</p>
            ) : null}
          </div>
        ) : null}
        {children}
      </BlockPanel>
    </Block>
  );
}

/** The plan while it loads: the shapes of the block (the plan Free, the most common: its sentence and the three limits), and a line the screen reader reads. */
export function PlanLoading() {
  return (
    <BlockSkeleton label="Carregando a assinatura…" titleLine>
      <BlockSentenceSkeleton oneLine />
      <div className="grid gap-3">
        <MeterRowSkeleton />
        <MeterRowSkeleton />
        <MeterRowSkeleton />
      </div>
    </BlockSkeleton>
  );
}

/** The plan could not be read: what happened, and "Tentar novamente" when it may help. */
export function PlanLoadError({
  busy,
  onBlur,
  onFocus,
  onRetry,
  refusal,
}: {
  busy?: boolean;
  onBlur?: FocusEventHandler<HTMLButtonElement>;
  onFocus?: FocusEventHandler<HTMLButtonElement>;
  onRetry: () => void;
  refusal: Refusal;
}) {
  return (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertTitle>A assinatura não carregou.</AlertTitle>
      <AlertDescription stacked>
        {refusal.text}
        {refusal.retry ? (
          <RetryButton
            aria-busy={busy}
            aria-disabled={busy ? true : undefined}
            onBlur={onBlur}
            onClick={onRetry}
            onFocus={onFocus}
          />
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/**
 * The rule of the refund, where it is true, and the supplier, always; the Terms and the Privacy Policy are the
 * shell's (AS-14, Emenda 2).
 */
export function SubscriptionFooter({ plan }: { plan: BillingPlanView }) {
  const rule = refundRuleLine(plan);
  const { before, taxId } = splitSupplierTaxId(SUPPLIER_LINE);
  return (
    <footer className={cn("grid gap-1", SUPPORT_CLASS)}>
      {rule ? <p className="m-0">{rule}</p> : null}
      {/* "CNPJ" and its number are one piece: on a narrow card the line wraps before the label and not between it and the number */}
      <p className="m-0">
        {before}
        {taxId ? <span className="whitespace-nowrap">{taxId}</span> : null}
      </p>
    </footer>
  );
}

/**
 * The sale line under the use of a Free store: what the Pro costs by the month, and "Ver o Pro", which brings the offer
 * below into view and puts the focus on its title, so the price is not found only after the whole plan is read.
 */
export function ProTeaser({ plan }: { plan: BillingPlanView }) {
  const monthly = offerCycles(plan).find((cycle) => cycle.cycleMonths === 1);
  const show = useCallback(() => {
    focusHeading(OFFER_TITLE_ID, { scroll: true });
  }, []);
  // the offer draws a notice and no block when the catalog has no price or the server no method: there is nothing to go to
  if (!monthly || offerMethods(plan).length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-(--card-spacing)">
      {/* "R$ 24,90 por mês." is one piece: on a narrow card the line wraps before the amount and not between it and "por mês.", which would leave that word alone on the last line; max-w-full lets it wrap inside when the text is enlarged past the card */}
      <p className="m-0 text-support">
        No plano mensal, o Pro custa{" "}
        <span className="inline-block max-w-full">
          <MoneyText inline text={monthly.price} /> por mês.
        </span>
      </p>
      <Button
        className={WRAPS}
        onClick={show}
        size="sm"
        type="button"
        variant="outline"
      >
        Ver o Pro
      </Button>
    </div>
  );
}
