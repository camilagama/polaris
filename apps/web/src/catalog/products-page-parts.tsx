import type { ProductReadModel } from "@polaris/contracts";
import { type ComponentProps, type Ref, useContext } from "react";
import { countText } from "../lib/count-text";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { SearchField } from "@/ui/search-field";
import type { ProductListStatus } from "./product-list";
import { ScreenTitle, TitleLine } from "../app-shell/screen-title";
import {
  ProductsActions,
  ProductsTitleContext,
} from "./products-title-actions";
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

/**
 * The title line of Produtos with its two actions. Inside the tabs they are on the title of the screen, above the tabs
 * (`ProductsTitleContext`): the line then keeps only the title for a screen reader and takes no room.
 */
export function ProductsHeader({ showNew, titleRef, ...actions }: HeaderProps) {
  const aboveTabs = useContext(ProductsTitleContext) !== null;
  return (
    <TitleLine
      action={showNew && !aboveTabs ? <ProductsActions {...actions} /> : null}
      canHaveAction={!aboveTabs}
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
