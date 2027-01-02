import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down";
import { MORE_DETAILS_TEXT } from "@/lib/more-details-text";
import { cn } from "@/lib/utils";
import { Button } from "@/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/ui/collapsible";
import { MoneyText } from "@/ui/hidden-values";
import { InsetBlock } from "@/ui/inset-block";
import { Money } from "@/ui/money";
import { H2_CLASS, NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import {
  type ConfirmedSaleView,
  ITEM_LABEL_SEPARATOR,
} from "./sale-form-model";
import { FeeValue } from "./sale-summary-panel";

type ConfirmedDetail = ConfirmedSaleView["saleDetails"][number];

/** Amounts, as opposed to words ("não se aplica"), dates and unknowns: what the receipt sets in Geist Mono. */
function isAmount(detail: ConfirmedDetail): boolean {
  return detail.tone === "known" || detail.tone === "zero";
}

/**
 * The lines of a receipt, shared by the block of one payment and by each part: the label is at the left and the value at
 * the right edge of the same line at every width, so a short value (the method, the installments, the term) does not cost
 * a line; a value that does not fit beside its label goes whole to the line below, at the right edge, instead of being
 * squeezed and cut inside a word. Amounts in mono.
 */
function ReceiptRows({
  details,
}: {
  details: ConfirmedSaleView["saleDetails"];
}) {
  return details.map((detail) => (
    <div
      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
      key={detail.label}
    >
      <dt
        className={cn("min-w-0", SUPPORT_CLASS, "[overflow-wrap:break-word]")}
      >
        {detail.label}
      </dt>
      <dd
        className={cn(
          "ml-auto min-w-0 text-pretty text-right text-sm [overflow-wrap:break-word]",
          isAmount(detail) && "font-mono tabular-nums"
        )}
      >
        {detail.tone === "plain" ? (
          <MoneyText text={detail.value} />
        ) : (
          <FeeValue line={{ text: detail.value, tone: detail.tone }} />
        )}
      </dd>
    </div>
  ));
}

/** The internal code of the sale, behind "Mais detalhes": for whoever talks to support, not for reading the sale. */
export function SaleIdDisclosure({ saleId }: { saleId: string }) {
  return (
    <Collapsible>
      <CollapsibleTrigger
        className="group/details"
        render={
          <Button
            className="-ml-1.25 px-1"
            size="sm"
            type="button"
            variant="ghost"
          />
        }
      >
        {MORE_DETAILS_TEXT}
        <ChevronDownIcon
          aria-hidden="true"
          className="motion-full:transition-transform group-data-[panel-open]/details:rotate-180"
          data-icon="inline-end"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="grid gap-0.5 pt-2" keepMounted>
        <span className={SUPPORT_CLASS}>Identificador da venda</span>
        <span className="font-mono text-muted-foreground text-xs [overflow-wrap:anywhere]">
          {saleId}
        </span>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** The dates of a sale without the line that carries its code, which `SaleIdDisclosure` shows. */
export function datesWithoutSaleId(
  sale: Pick<ConfirmedSaleView, "saleDetails" | "saleId">
): ConfirmedSaleView["saleDetails"] {
  return sale.saleDetails.filter((detail) => detail.value !== sale.saleId);
}

/**
 * The dates or the payment of a confirmed sale: label above, value below, in an `InsetBlock`. Two columns from 760 px, one on touch.
 * `receipt` writes it as the lines of a receipt instead, amounts in mono: the label is at the left and the value at the
 * right edge, and a line wraps when they do not fit together, the value going whole to the line below instead of being
 * squeezed into what the label leaves and cut inside a word.
 */
export function ConfirmedDetails({
  block,
  details,
  receipt = false,
}: {
  block?: "dates" | "payment";
  details: ConfirmedSaleView["saleDetails"];
  receipt?: boolean;
}) {
  if (details.length === 0) {
    return null;
  }
  if (receipt) {
    return (
      <InsetBlock data-receipt-block={block}>
        <dl className="grid gap-2">
          <ReceiptRows details={details} />
        </dl>
      </InsetBlock>
    );
  }
  const loud = details.filter((detail) => !detail.quiet);
  const quiet = details.filter((detail) => detail.quiet);
  return (
    <InsetBlock className="grid gap-3" data-receipt-block={block}>
      {loud.length > 0 ? (
        <dl className="grid gap-3 md:grid-cols-2">
          {loud.map((detail) => (
            <div className="grid gap-0.5" key={detail.label}>
              <dt className={SUPPORT_CLASS}>{detail.label}</dt>
              <dd className="text-sm [overflow-wrap:anywhere]">
                {detail.tone === "plain" ? (
                  <MoneyText text={detail.value} />
                ) : (
                  <FeeValue line={{ text: detail.value, tone: detail.tone }} />
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {quiet.length > 0 ? (
        <dl
          className={cn("flex flex-wrap gap-x-4 gap-y-0.5", SUPPORT_CLASS)}
          data-quiet-rows=""
        >
          {quiet.map((detail) => (
            <div className="flex flex-wrap gap-x-1.5" key={detail.label}>
              <dt>{detail.label}:</dt>
              <dd className="[overflow-wrap:anywhere]">{detail.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </InsetBlock>
  );
}

/**
 * "Produto · Variante" with the dot and the variant in one box, which goes whole to the next line instead of breaking
 * inside the variant; one wider than the line still wraps inside the box. The dot's space does not wrap, so a line
 * never ends in the dot. `end` is the punctuation that stays with the variant: the browser may break right after a box.
 */
export function ItemName({ end = "", label }: { end?: string; label: string }) {
  const at = label.lastIndexOf(ITEM_LABEL_SEPARATOR);
  if (at === -1) {
    return `${label}${end}`;
  }
  return (
    <>
      {label.slice(0, at)}{" "}
      <span className="inline-block max-w-full">
        <span className="whitespace-nowrap">· </span>
        {label.slice(at + ITEM_LABEL_SEPARATOR.length)}
        {end}
      </span>
    </>
  );
}

/**
 * The items of a confirmed sale as stored: product, quantities and prices, and the recorded cost. Each line has two
 * ends: the quantity and the charged price at the left (with the table price after them, only when it differs) and
 * the total of the item at the right edge, in the column of the subtotal. In the `receipt` the figures are in Geist
 * Mono; the name and the cost note stay at the left. The left part takes its narrowest width as its basis, so the
 * total stays beside the quantity while both fit and goes whole to the line below, at the right edge, when they do not;
 * the table price drops under the quantity before that happens. A screen reader hears the quantity, the charged price, the table
 * price and the total, in that order.
 */
export function ConfirmedItems({
  headingId,
  items,
  receipt = false,
}: {
  headingId: string;
  items: ConfirmedSaleView["items"];
  receipt?: boolean;
}) {
  return (
    <section aria-labelledby={headingId} className="grid gap-2">
      <h3 className={H2_CLASS} id={headingId}>
        Itens
      </h3>
      <ul className="grid gap-2">
        {items.map((item) => (
          <li className="grid gap-0.5" key={item.key}>
            <span className={NAME_CLASS}>
              <ItemName label={item.label} />
            </span>
            <p
              className={cn(
                "flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 tabular-nums",
                receipt && "font-mono"
              )}
            >
              <span className="min-w-0 flex-[1_1_min-content]">
                <span className="whitespace-nowrap">
                  <MoneyText text={item.chargedText} />
                </span>
                {item.listedAmount ? (
                  <>
                    <span className="sr-only">,</span>{" "}
                    <span className="whitespace-nowrap text-muted-foreground">
                      <span className="font-sans">tabela</span>{" "}
                      <MoneyText text={item.listedAmount} />
                    </span>
                  </>
                ) : null}
              </span>
              <span className="ml-auto text-right">
                <span className="sr-only">Total do item: </span>
                <MoneyText text={item.totalText} />
              </span>
            </p>
            <span className={cn(SUPPORT_CLASS, "text-balance")}>
              <MoneyText text={item.costText} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The payment of a sale paid in more than one part, in the `Pagamento` block of the receipt and of the summary after
 * the confirmation: one block per part, in the order the server sends them (by position). The method is in full, the amount of the part
 * in Geist Mono at the right edge, the installments on the line below, and under them the profile, rule, fees and
 * settlement estimate of that part. There is no line with the sum: the total is written once, at the top of the receipt.
 * The group is named "Pagamento em N partes" so a screen reader announces the block before the parts.
 */
export function ConfirmedPaymentParts({
  parts,
}: {
  parts: NonNullable<ConfirmedSaleView["paymentParts"]>;
}) {
  return (
    <ol
      aria-label={`Pagamento em ${parts.length} partes`}
      className="grid gap-3"
      data-receipt-block="payment-parts"
    >
      {parts.map((part, index) => (
        <li data-payment-part={index + 1} key={part.position}>
          <InsetBlock className="grid gap-2">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="min-w-0 font-medium [overflow-wrap:break-word]">
                <span className="sr-only">{`Parte ${index + 1}: `}</span>
                {part.methodText}
              </span>
              <span className="ml-auto min-w-0 text-right">
                <Money text={part.amountText} />
              </span>
            </p>
            {part.installmentText ? (
              <p className="text-muted-foreground text-xs">
                {part.installmentText}
              </p>
            ) : null}
            <dl className="grid gap-2">
              <ReceiptRows details={part.details} />
            </dl>
          </InsetBlock>
        </li>
      ))}
    </ol>
  );
}
