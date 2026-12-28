import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import type { MouseEvent, RefObject } from "react";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button } from "@/ui/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@/ui/collapsible";
import { TextLink } from "@/ui/text-link";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { navigateInApp } from "../app-shell/address";
import { legacyAddress } from "../app-shell/navigation-model";
import { PHONE_QUERY } from "../lib/breakpoints";
import { isPlainClick } from "../lib/plain-click";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import {
  type PeriodQuality,
  qualitySummary,
  qualityView,
} from "./dashboard-model";

const UNKNOWN_COST_STOCK_HREF = "/inventory?filtro=sem-custo";

function openUnknownCostStock(event: MouseEvent<HTMLAnchorElement>) {
  if (!isPlainClick(event)) {
    return;
  }
  event.preventDefault();
  navigateInApp(UNKNOWN_COST_STOCK_HREF);
}

const PAYMENT_METHODS_HREF = "/payment-profiles";

function openPaymentMethods(event: MouseEvent<HTMLAnchorElement>) {
  if (!isPlainClick(event)) {
    return;
  }
  event.preventDefault();
  // an old address is rewritten only on a load of the page: a click that stays in the app goes where it leads
  const tabAddress = legacyAddress(
    PAYMENT_METHODS_HREF,
    "",
    "",
    window.matchMedia(PHONE_QUERY).matches
  );
  navigateInApp(tabAddress ?? PAYMENT_METHODS_HREF);
}

/**
 * How complete the estimate is. Complete is a quiet line, partial is a warning in one line that counts what was left
 * out, with the list of what is missing behind "Ver o que falta". It sits under the cards so the screen opens with the
 * number; it is never hidden. The tone is always in the text, never only in the color. (No data is not shown here: the
 * screen says it with the empty state.)
 */
export function QualityBanner({
  liveFigures = false,
  quality,
  title,
}: {
  liveFigures?: boolean;
  quality: PeriodQuality;
  title?: RefObject<HTMLHeadingElement | null>;
}) {
  const view = qualityView(quality);
  const offersStock = liveFigures && quality.missing.includes("unknown_cost");
  const stockFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    offersStock,
    title
  );
  const offersPaymentMethods =
    liveFigures &&
    (quality.missing.includes("unknown_processing_fee") ||
      quality.missing.includes("unknown_anticipation_fee"));
  const paymentMethodsFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    offersPaymentMethods,
    title
  );
  return (
    <section aria-label="Qualidade dos dados">
      {view.tone === "partial" ? (
        <Alert className="gap-y-0" variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          {/* the description puts 16 px under every `p` that is not the last child, and the closed panel (`keepMounted`) still follows the first one: without `mb-0` a strip is left under the line; the icon spans two rows, so the `gap-y-0` of the `Alert` keeps its 2 px row gap from adding one more */}
          <AlertDescription className="[&_p:not(:last-child)]:mb-0">
            <Collapsible>
              {/* the negative margin keeps the button (28 px, 32 px on touch) inside the 20 px line when the text fits beside it; when the button wraps to its own row, `gap-y-3` (12 px) is more than that overhang plus the 5 px of the focus ring (3 px line, 2 px offset), so neither the ring nor a hover fill reaches the line above; the no-break space keeps the width of the space that sat between the text and the button; `-ml-1.25 pl-1` starts the label of a button on its own row at the edge of the text above, and the `gap-x-2.75` hands back the 11 px that this takes from the button (6 px less padding and 5 px of negative margin); the column gap only exists between two items on the same row, so beside the text the label stays where it was and the text never loses width to it; the turned chevron already says it is open */}
              <p className="flex flex-wrap items-center gap-x-2.75 gap-y-3">
                <span>{qualitySummary(quality) ?? view.title}&nbsp;</span>
                <CollapsibleTrigger
                  className="group/missing -my-1 touch:-my-1.5 -ml-1.25 pl-1 aria-expanded:bg-transparent"
                  render={<Button size="sm" variant="ghost" />}
                >
                  Ver o que falta
                  <ChevronDownIcon
                    aria-hidden="true"
                    className="motion-full:transition-transform group-data-[panel-open]/missing:rotate-180"
                    data-icon="inline-end"
                  />
                </CollapsibleTrigger>
              </p>
              <CollapsiblePanel className="grid gap-2 pt-2" keepMounted>
                <ul className="list-disc pl-4">
                  {view.messages.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
                <p>
                  O que não é conhecido fica de fora das contas, nunca entra
                  como zero.
                </p>
                {offersStock ? (
                  <>
                    <p>
                      Custo informado agora vale só para as próximas vendas.
                    </p>
                    <TextLink
                      className="w-fit"
                      href={UNKNOWN_COST_STOCK_HREF}
                      onBlur={stockFocus.onBlur}
                      onClick={openUnknownCostStock}
                      onFocus={stockFocus.onFocus}
                    >
                      Ver estoque sem custo
                    </TextLink>
                  </>
                ) : null}
                {offersPaymentMethods ? (
                  <>
                    <p>
                      Taxa cadastrada agora vale só para as próximas vendas:
                      escolha a forma de receber ao vender. Onde não há taxa,
                      como no dinheiro, informe “Nenhuma”.
                    </p>
                    <TextLink
                      className="w-fit"
                      href={PAYMENT_METHODS_HREF}
                      onBlur={paymentMethodsFocus.onBlur}
                      onClick={openPaymentMethods}
                      onFocus={paymentMethodsFocus.onFocus}
                    >
                      Ver formas de receber
                    </TextLink>
                  </>
                ) : null}
              </CollapsiblePanel>
            </Collapsible>
          </AlertDescription>
        </Alert>
      ) : (
        <p className={SUPPORT_CLASS} role="status">
          {view.title}.{" "}
          {view.messages.map((message) => (
            <span key={message}>{message}</span>
          ))}
        </p>
      )}
    </section>
  );
}
