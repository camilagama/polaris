import UploadIcon from "lucide-react/dist/esm/icons/upload";
import { type MouseEvent, type ReactNode, useCallback } from "react";
import { cn } from "@/lib/utils";
import { LinkButton } from "@/ui/link-button";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { navigateInApp } from "../app-shell/address";
import { canReceiveBySpreadsheet } from "../catalog/products-link-model";
import { TITLE_ACTION_CLASS } from "../app-shell/screen-title";
import { useConnectionOnline } from "../lib/browser-connection";
import { isPlainClick } from "../lib/plain-click";

const RECEIPT_IMPORT_HREF = "/products?importar=entrada";
const RECEIPT_IMPORT_OFFLINE_REASON_ID = "inventory-receipt-import-offline";

/**
 * "Dar entrada por planilha": the import dialog lives in Produtos, so the button leads to the address that opens it on
 * the entry of stock. Like every import, it needs the connection to send, so offline it says why and goes nowhere.
 */
function ReceiptImportLink({ offline }: { offline: boolean }) {
  const online = useConnectionOnline();
  const disabled = offline || !online;
  const handleClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (disabled) {
        event.preventDefault();
        return;
      }
      if (!isPlainClick(event)) {
        return;
      }
      event.preventDefault();
      navigateInApp(RECEIPT_IMPORT_HREF);
    },
    [disabled]
  );
  return (
    <div className="grid gap-1">
      <LinkButton
        aria-describedby={
          disabled ? RECEIPT_IMPORT_OFFLINE_REASON_ID : undefined
        }
        aria-disabled={disabled || undefined}
        className={TITLE_ACTION_CLASS}
        href={RECEIPT_IMPORT_HREF}
        onClick={handleClick}
        variant="outline"
      >
        <UploadIcon aria-hidden="true" data-icon="inline-start" />
        Dar entrada por planilha
      </LinkButton>
      {disabled ? (
        // `w-0 min-w-full`: the sentence takes the width of the button and never widens the box
        <p
          className={cn(SUPPORT_CLASS, "w-0 min-w-full")}
          id={RECEIPT_IMPORT_OFFLINE_REASON_ID}
        >
          Dar entrada por planilha precisa de conexão.
        </p>
      ) : null}
    </div>
  );
}

/** The action of the title line: none when the store has no variant to receive into or the role cannot send the entry. */
export function receiptImportAction(
  noVariantsAtAll: boolean,
  role: string,
  offline: boolean
): ReactNode {
  return noVariantsAtAll || !canReceiveBySpreadsheet(role) ? null : (
    <ReceiptImportLink offline={offline} />
  );
}
