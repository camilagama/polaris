import CheckIcon from "lucide-react/dist/esm/icons/check";
import { type RefObject, useCallback, useId, useState } from "react";
import { Block } from "@/ui/block";
import { Button } from "@/ui/button";
import { MoneyText } from "@/ui/hidden-values";
import { Separator } from "@/ui/separator";
import { TextLink } from "@/ui/text-link";
import { H2_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import {
  ConfirmedDetails,
  ConfirmedItems,
  ConfirmedPaymentParts,
  datesWithoutSaleId,
  SaleIdDisclosure,
} from "./confirmed-sale-parts";
import { OfflineReason, SaleCustomerPanel } from "./sale-customer-panel";
import type { ConfirmedSaleView } from "./sale-form-model";
import { saleDetailHref } from "./sale-history-model";
import { LeaderRow, Perforation } from "./sale-summary-panel";

/** The confirmed sale exactly as stored: items, totals, payment and fees (the detail page has its own, in `Receipt`). */
function ConfirmedReceipt({ sale }: { sale: ConfirmedSaleView }) {
  return (
    <>
      <div className="grid gap-4">
        <ConfirmedDetails details={datesWithoutSaleId(sale)} />
        <ConfirmedItems headingId="sale-confirmed-items" items={sale.items} />
      </div>
      <div className="-mx-(--card-spacing)">
        <Perforation />
      </div>
      <dl className="grid gap-2">
        {sale.totals.map((row) =>
          row.tone === "total" ? (
            <div
              className="flex items-baseline justify-between gap-3 border-border border-t pt-2 font-semibold text-value-md"
              key={row.key}
            >
              <dt>{row.label}</dt>
              <dd>
                <MoneyText text={row.value} />
              </dd>
            </div>
          ) : (
            <LeaderRow
              key={row.key}
              label={row.label}
              tone={row.tone}
              value={<MoneyText text={row.value} />}
            />
          )
        )}
      </dl>
      <div className="grid gap-2">
        <h3 className={H2_CLASS}>Pagamento</h3>
        {sale.paymentParts ? (
          <ConfirmedPaymentParts parts={sale.paymentParts} />
        ) : (
          <ConfirmedDetails details={sale.paymentDetails} />
        )}
        <p className={SUPPORT_CLASS}>{sale.note}</p>
        <SaleIdDisclosure saleId={sale.saleId} />
      </div>
    </>
  );
}

interface SaleCustomerProps {
  organizationId: string;
  saleId: string;
}

/**
 * The customer of the sale just confirmed: one button, whose touch opens the choice. Nothing about customers is read
 * before it; from the touch on it is the panel of the sale, without its own card (it is inside the sale's). Without a
 * connection the button is off with its reason, so the touch reads nothing.
 */
function ConfirmedSaleCustomer({ organizationId, saleId }: SaleCustomerProps) {
  const [asked, setAsked] = useState(false);
  const handleAsk = useCallback(() => setAsked(true), []);
  const online = useConnectionOnline();
  const offlineId = useId();
  return asked ? (
    <SaleCustomerPanel
      afterSale
      headingLevel={3}
      organizationId={organizationId}
      saleId={saleId}
    />
  ) : (
    <div className="grid justify-items-start gap-2">
      <Button
        {...connectionControlProps(online, offlineId)}
        onClick={online ? handleAsk : undefined}
        type="button"
        variant="outline"
      >
        Associar cliente
      </Button>
      {online ? null : <OfflineReason id={offlineId} />}
    </div>
  );
}

const FIRST_SALE_LINE_ID = "sale-first-sale-line";

/** Only for the first sale of the store the server confirmed in this tab: where the day and the estimated result are. */
function FirstSaleLine() {
  return (
    <p className={SUPPORT_CLASS} id={FIRST_SALE_LINE_ID}>
      1ª venda registrada. Veja o Hoje no{" "}
      <TextLink aria-label="Ver o Início" href="/">
        Início
      </TextLink>{" "}
      e o resultado estimado em{" "}
      <TextLink aria-label="Ver o Resultado" href="/dashboard">
        Resultado
      </TextLink>
      .
    </p>
  );
}

interface ConfirmedPanelProps {
  firstSale: boolean;
  organizationId: string;
  panelRef: RefObject<HTMLElement | null>;
  sale: ConfirmedSaleView;
}

export function ConfirmedSalePanel({
  firstSale,
  organizationId,
  panelRef,
  sale,
}: ConfirmedPanelProps) {
  const focusTarget = useCallback(
    (node: HTMLDivElement | null) => {
      panelRef.current = node;
    },
    [panelRef]
  );
  return (
    <Block
      aria-describedby={firstSale ? FIRST_SALE_LINE_ID : undefined}
      className="focus-ring"
      ref={focusTarget}
      tabIndex={-1}
      title={
        <span className="flex items-center gap-2" role="status">
          <CheckIcon aria-hidden="true" className="size-4 shrink-0" />
          {sale.headline}
        </span>
      }
      variant="plain"
    >
      <ConfirmedReceipt sale={sale} />
      <div className="-mx-(--card-spacing)">
        <Separator />
      </div>
      <div className="grid justify-items-start gap-3">
        <TextLink href={saleDetailHref(sale.saleId)}>
          Ver detalhes e histórico da venda
        </TextLink>
        <p className={SUPPORT_CLASS}>
          O formulário abaixo foi reiniciado para uma nova venda.
        </p>
        <ConfirmedSaleCustomer
          key={sale.saleId}
          organizationId={organizationId}
          saleId={sale.saleId}
        />
      </div>
      {firstSale ? <FirstSaleLine /> : null}
    </Block>
  );
}
