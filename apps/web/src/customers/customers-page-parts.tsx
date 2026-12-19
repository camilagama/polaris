import PlusIcon from "lucide-react/dist/esm/icons/plus";
import UploadIcon from "lucide-react/dist/esm/icons/upload";
import {
  type ComponentType,
  type MouseEvent,
  type Ref,
  useCallback,
  useRef,
  useState,
} from "react";
import {
  ScreenTitle,
  TITLE_ACTION_CLASS,
  TitleLine,
} from "../app-shell/screen-title";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { Button } from "@/ui/button";
import { SearchField } from "@/ui/search-field";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { useConnectionOnline } from "../lib/browser-connection";
import type { CustomerImportDialogProps } from "./customer-import/customer-import-dialog";

/* The small parts of the customers screen: the title and the strip that says what still works without a connection. */

const IMPORT_OFFLINE_REASON_ID = "customers-import-offline-reason";

interface ImportButtonProps {
  importButtonRef: Ref<HTMLButtonElement>;
  isOffline: boolean;
  onImport: () => void;
}

/** "Importar planilha" with the reason it is off for lack of connection right under it: the import never goes to the offline queue. */
function ImportButton({
  importButtonRef,
  isOffline,
  onImport,
}: ImportButtonProps) {
  const importOffline = !useConnectionOnline() || isOffline;
  return (
    <div className="grid gap-1">
      <Button
        aria-describedby={importOffline ? IMPORT_OFFLINE_REASON_ID : undefined}
        aria-disabled={importOffline || undefined}
        className={TITLE_ACTION_CLASS}
        onClick={importOffline ? undefined : onImport}
        ref={importButtonRef}
        type="button"
        variant="outline"
      >
        <UploadIcon aria-hidden="true" data-icon="inline-start" />
        Importar planilha
      </Button>
      {importOffline ? (
        <p className={SUPPORT_CLASS} id={IMPORT_OFFLINE_REASON_ID}>
          Importar planilha precisa de conexão.
        </p>
      ) : null}
    </div>
  );
}

interface CustomersHeaderProps {
  /** The outline button beside "Novo cliente"; only on the list of the active ones. */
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
      className={REGISTRY_LIST_WIDTH}
      action={
        newButton ? (
          <>
            <Button
              className={`${TITLE_ACTION_CLASS} min-[47.5rem]:order-2`}
              disabled={newButton.disabled}
              onClick={newButton.onClick}
              ref={newButton.ref}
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

/**
 * The import of a spreadsheet: its code and the reading of the CSV are a chunk of their own, downloaded the first time
 * the person opens it and kept out of the precache (there is no import offline, `pwa/service-worker-plugin.ts`).
 */
export function useCustomerImportDialog(onLoadFailed: () => void) {
  const [open, setOpen] = useState(false);
  const [Dialog, setDialog] =
    useState<ComponentType<CustomerImportDialogProps> | null>(null);
  const loading = useRef<boolean>(false);
  const failedRef = useRef(onLoadFailed);
  failedRef.current = onLoadFailed;
  const openImport = useCallback(() => {
    setOpen(true);
    if (loading.current) {
      return;
    }
    loading.current = true;
    import("./customer-import/customer-import-dialog")
      .then((module) => setDialog(() => module.CustomerImportDialog))
      .catch(() => {
        loading.current = false;
        setOpen(false);
        failedRef.current();
      });
  }, []);
  const closeImport = useCallback(() => setOpen(false), []);
  return { closeImport, Dialog, open, openImport };
}

/** The dialog of the import once its chunk arrived. */
export function CustomerImportSlot({
  Dialog,
  ...props
}: CustomerImportDialogProps & {
  Dialog: ComponentType<CustomerImportDialogProps> | null;
}) {
  return Dialog ? <Dialog {...props} /> : null;
}
