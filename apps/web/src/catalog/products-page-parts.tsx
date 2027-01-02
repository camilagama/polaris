import PlusIcon from "lucide-react/dist/esm/icons/plus";
import RefreshCwIcon from "lucide-react/dist/esm/icons/refresh-cw";
import UploadIcon from "lucide-react/dist/esm/icons/upload";
import type { ProductReadModel } from "@polaris/contracts";
import { type ComponentProps, type Ref, useContext } from "react";
import { useConnectionOnline } from "../lib/browser-connection";
import { countText } from "../lib/count-text";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { Button } from "@/ui/button";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { SearchField } from "@/ui/search-field";
import { SUPPORT_CLASS } from "@/ui/title-class";
import type { ProductListStatus } from "./product-list";
import {
  ScreenTitle,
  TITLE_ACTION_CLASS,
  TITLE_CREATE_CLASS,
  TitleLine,
} from "../app-shell/screen-title";
import { ProductsTitleContext } from "./products-title";
import { REGISTRY_LIST_WIDTH } from "./screen-parts";

/* The small parts of the products screen: the title with its button, the notices, the search and the two lists. */

export const PRODUCT_STATUS_OPTIONS: ReadonlyArray<
  readonly [ProductListStatus, string]
> = [
  ["active", "Ativos"],
  ["archived", "Arquivados"],
];

interface HeaderProps extends ComponentProps<typeof ProductsActions> {
  /** A new product is made in the active list only (and imported there too). */
  showNew: boolean;
  /** Gets the focus when "Tentar novamente" of the list removes the button that had it. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/**
 * What Produtos says when the import closes on "Ver os produtos" (here, not in the import's chunk: the page says it).
 */
export function importedNotice(entered: number): string {
  if (entered === 0) {
    return "Nenhum produto importado.";
  }
  return `${countText(entered, "produto importado", "produtos importados")}.`;
}

/** A tab of the product dialog holding work that was not sent, and the labels of the buttons that send it. */
interface PendingTab {
  saves: readonly string[];
  tab: string;
}

const UNSENT_TAB_NAMES = [
  ["variantes", "Variantes"],
  ["imagens", "Imagens"],
] as const;

/** Where the work typed in a tab is sent from: "em Salvar preço e Salvar SKU na aba Variantes". */
function unsentTabText(saves: readonly string[], name: string): string {
  return saves.length > 0
    ? `em ${saves.join(" e ")} na aba ${name}`
    : `no botão de salvar da aba ${name}`;
}

export type RowAction = "archive" | "restore";

const ROW_ACTION_NAMES: Record<RowAction, string> = {
  archive: "Arquivar",
  restore: "Restaurar",
};

/** A refusal or a doubt of a row names the action and the product: it may be read over another product's window. */
export function rowRefusal(
  action: RowAction,
  name: string,
  message: string
): string {
  return `${ROW_ACTION_NAMES[action]} “${name}”: ${message}`;
}

/**
 * What a saved edit says. With work left in another tab (the dialog stays open) it says which button sends it, and
 * leaves "Nada mudou." out: the person did change something, only not what this button saves.
 */
export function editNotice(
  product: ProductReadModel,
  changed: boolean,
  unsent: readonly PendingTab[]
): string {
  const where = UNSENT_TAB_NAMES.flatMap(([tab, name]) => {
    const found = unsent.find((entry) => entry.tab === tab);
    return found ? [unsentTabText(found.saves, name)] : [];
  });
  const saved = changed ? `Produto “${product.name}” atualizado.` : "";
  if (where.length === 0) {
    return changed ? saved : NOTHING_CHANGED_TEXT;
  }
  const missing = `Falta tocar ${where.join(" e ")}.`;
  return changed ? `${saved} ${missing}` : missing;
}

/**
 * What the page says when the product of an open dialog is no longer in the list (changed on another device). The
 * name is the last one the list showed, not the one being typed.
 */
export function leftListNotice(name: string | null, unsaved: boolean): string {
  const said = `${name === null ? "Este produto" : `“${name}”`} mudou em outro aparelho e saiu desta lista.`;
  return unsaved ? `${said} Suas alterações não foram salvas.` : said;
}

/** Read with "Importar planilha" while it is off for lack of connection. */
const IMPORT_OFFLINE_REASON_ID = "products-import-offline-reason";

interface ProductsActionsProps {
  buttonRef: Ref<HTMLButtonElement>;
  importButtonRef: Ref<HTMLButtonElement>;
  /** The device's copy says there is no connection (the offline runtime). */
  isOffline: boolean;
  /** The chunk of the import dialog is still coming: the button says it is working and a second tap does nothing. */
  loadingImport?: boolean;
  onImport: () => void;
  onNew: () => void;
}

/** "Importar planilha" with the reason it is off for lack of connection right under it. */
function ImportButton({
  importButtonRef,
  isOffline,
  loadingImport = false,
  onImport,
}: Omit<ProductsActionsProps, "buttonRef" | "onNew">) {
  // the import never goes to the offline queue: without a connection "Importar planilha" stays reachable, off, and
  // reads why
  const importOffline = !useConnectionOnline() || isOffline;
  return (
    <div className="grid gap-1 min-[47.5rem]:order-1">
      <Button
        aria-busy={loadingImport || undefined}
        aria-describedby={importOffline ? IMPORT_OFFLINE_REASON_ID : undefined}
        aria-disabled={importOffline || loadingImport || undefined}
        className={TITLE_ACTION_CLASS}
        onClick={importOffline || loadingImport ? undefined : onImport}
        ref={importButtonRef}
        type="button"
        variant="outline"
      >
        {loadingImport ? (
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

/**
 * "Novo produto" is the main action and "Importar planilha" the outline button beside it from 760 px, and right under
 * it on a phone: it stays where the person looks for it, never after the list.
 */
export function ProductsActions({
  buttonRef,
  onNew,
  ...importing
}: ProductsActionsProps) {
  return (
    <>
      <Button
        className={`${TITLE_CREATE_CLASS} min-[47.5rem]:order-2`}
        onClick={onNew}
        ref={buttonRef}
        size="xl"
        type="button"
      >
        <PlusIcon aria-hidden="true" data-icon="inline-start" />
        Novo produto
      </Button>
      <ImportButton {...importing} />
    </>
  );
}

/**
 * The title line of Produtos with its two actions. Inside the tabs they are on the title of the screen, above the tabs
 * (`ProductsTitleContext`): the line then keeps only the title for a screen reader and takes no room.
 */
export function ProductsHeader({ showNew, titleRef, ...actions }: HeaderProps) {
  const aboveTabs = useContext(ProductsTitleContext) !== null;
  return (
    <TitleLine
      action={showNew && !aboveTabs ? <ProductsActions {...actions} /> : null}
      className={REGISTRY_LIST_WIDTH}
      tabNamesIt
    >
      <ScreenTitle ref={titleRef} tabIndex={-1}>
        Produtos
      </ScreenTitle>
    </TitleLine>
  );
}

/** The id of the offline notice: the archived notice's "Desfazer" points at it while it is off for lack of connection. */
export const OFFLINE_NOTICE_ID = "products-offline-notice";

interface LoadErrorProps
  extends Pick<ComponentProps<typeof ReadErrorNotice>, "onBlur" | "onFocus"> {
  message: string;
  onRetry: () => void;
}

export function LoadErrorNotice({
  message,
  onBlur,
  onFocus,
  onRetry,
}: LoadErrorProps) {
  return (
    <ReadErrorNotice
      message={message}
      onBlur={onBlur}
      onFocus={onFocus}
      onRetry={onRetry}
    />
  );
}

interface SearchProps {
  fill?: boolean;
  onChange: (value: string) => void;
  value: string;
}

export function ProductSearch({ fill = false, onChange, value }: SearchProps) {
  return (
    <SearchField
      className={fill ? "" : "md:max-w-sm"}
      label="Buscar produto"
      // the hint is long: it leaves the field at a larger width than the default (ui/search-field.tsx)
      narrowBelowRem={15}
      onValueChange={onChange}
      placeholder="Produto, variante ou SKU"
      value={value}
    />
  );
}
