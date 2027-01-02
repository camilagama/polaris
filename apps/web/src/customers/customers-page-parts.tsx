import PlusIcon from "lucide-react/dist/esm/icons/plus";
import RefreshCwIcon from "lucide-react/dist/esm/icons/refresh-cw";
import UploadIcon from "lucide-react/dist/esm/icons/upload";
import type { ComponentType, MouseEvent, Ref } from "react";
import {
  ScreenTitle,
  TITLE_ACTION_CLASS,
  TITLE_CREATE_CLASS,
  TitleLine,
} from "../app-shell/screen-title";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { Button } from "@/ui/button";
import { SearchField } from "@/ui/search-field";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useLazyDialog } from "@/ui/use-lazy-dialog";
import { useConnectionOnline } from "../lib/browser-connection";
import type { CustomerImportDialogProps } from "./customer-import/customer-import-dialog";

/* The small parts of the customers screen: the title and the strip that says what still works without a connection. */

const IMPORT_OFFLINE_REASON_ID = "customers-import-offline-reason";

interface ImportButtonProps {
  importButtonRef: Ref<HTMLButtonElement>;
  isOffline: boolean;
  /** The chunk of the dialog is still coming: the button says it is working and a second tap does nothing. */
  loading?: boolean;
  onImport: () => void;
}

function ImportButton({
  importButtonRef,
  isOffline,
  loading = false,
  onImport,
}: ImportButtonProps) {
  const importOffline = !useConnectionOnline() || isOffline;
  return (
    <div className="grid gap-1">
      <Button
        aria-describedby={importOffline ? IMPORT_OFFLINE_REASON_ID : undefined}
        aria-busy={loading || undefined}
        aria-disabled={importOffline || loading || undefined}
        className={TITLE_ACTION_CLASS}
        onClick={importOffline || loading ? undefined : onImport}
        ref={importButtonRef}
        type="button"
        variant="outline"
      >
        {loading ? (
          <RefreshCwIcon
            aria-hidden="true"
            className="motion-full:animate-spin"
            data-icon="inline-start"
          />
        ) : (
          <UploadIcon aria-hidden="true" data-icon="inline-start" />
        )}
        Importar planilha
      </Button>
      {importOffline ? (
        // `w-0 min-w-full`: the sentence takes the width of the button and never widens the box
        <p
          className={`${SUPPORT_CLASS} w-0 min-w-full`}
          id={IMPORT_OFFLINE_REASON_ID}
        >
          Importar planilha precisa de conexão.
        </p>
      ) : null}
    </div>
  );
}

interface CustomersHeaderProps {
  importButton?: ImportButtonProps | null;
  /** The button that opens the form of a new customer; only on the list of the active ones. */
  newButton: {
    disabled: boolean;
    onClick: (event: MouseEvent<HTMLButtonElement>) => void;
    ref: Ref<HTMLButtonElement>;
  } | null;
  /** Gets the focus when "Tentar novamente" of the list removes the button that had it. */
  titleRef?: Ref<HTMLHeadingElement>;
}

export function CustomersHeader({
  importButton,
  newButton,
  titleRef,
}: CustomersHeaderProps) {
  return (
    <TitleLine
      // aligned at the top: the reason under "Importar planilha" grows the line and must not push the title down
      className={`${REGISTRY_LIST_WIDTH} min-[47.5rem]:items-start`}
      action={
        newButton ? (
          <>
            <Button
              className={`${TITLE_CREATE_CLASS} min-[47.5rem]:order-2`}
              disabled={newButton.disabled}
              onClick={newButton.onClick}
              ref={newButton.ref}
              size="xl"
              type="button"
            >
              <PlusIcon aria-hidden="true" data-icon="inline-start" />
              Novo cliente
            </Button>
            {importButton ? (
              <div className="min-[47.5rem]:order-1">
                <ImportButton {...importButton} />
              </div>
            ) : null}
          </>
        ) : null
      }
    >
      <ScreenTitle ref={titleRef} tabIndex={-1}>
        Clientes
      </ScreenTitle>
    </TitleLine>
  );
}

interface CustomerSearchProps {
  onChange: (value: string) => void;
  value: string;
}

/** The search of the list, as in Produtos: by name, phone or e-mail, on the rows already read. */
export function CustomerSearch({ onChange, value }: CustomerSearchProps) {
  return (
    <SearchField
      className="md:max-w-sm"
      label="Buscar cliente"
      narrowBelowRem={15}
      onValueChange={onChange}
      placeholder="Nome, telefone ou e-mail"
      value={value}
    />
  );
}

/** Its code is a chunk downloaded on first open and kept out of the precache. */
export function useCustomerImportDialog(onLoadFailed: () => void) {
  return useLazyDialog<CustomerImportDialogProps>(
    () =>
      import("./customer-import/customer-import-dialog").then(
        (module) => module.CustomerImportDialog
      ),
    onLoadFailed
  );
}

export function CustomerImportSlot({
  Dialog,
  ...props
}: CustomerImportDialogProps & {
  Dialog: ComponentType<CustomerImportDialogProps> | null;
}) {
  return Dialog ? <Dialog {...props} /> : null;
}
