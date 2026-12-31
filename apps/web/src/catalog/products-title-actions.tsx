import PlusIcon from "lucide-react/dist/esm/icons/plus";
import RefreshCwIcon from "lucide-react/dist/esm/icons/refresh-cw";
import UploadIcon from "lucide-react/dist/esm/icons/upload";
import {
  createContext,
  type Ref,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/ui/button";
import { SUPPORT_CLASS } from "@/ui/title-class";
import {
  TITLE_ACTION_CLASS,
  TITLE_CREATE_CLASS,
} from "../app-shell/screen-title";
import { useConnectionOnline } from "../lib/browser-connection";
import { filterLeftAt } from "../lib/list-return";
import type { ProductListStatus } from "./product-list";
import { readProductsLink } from "./products-link-model";

/* The two actions of Produtos, and how the title above the tabs reaches the dialogs that live in the tab. */

export type ProductsTitleAction = "import" | "new";

interface ProductsTabState {
  loadingImport: boolean;
  status: ProductListStatus;
}

/** What the title above the tabs and the tab Produtos say to each other. */
interface ProductsTitleLink {
  /** Runs the action in the tab, or keeps it until the tab connects: its chunk may still be coming. */
  ask: (action: ProductsTitleAction) => void;
  /** The tab takes the actions from here on, with the one that was waiting; returns how to stop. */
  connect: (run: (action: ProductsTitleAction) => void) => () => void;
  /** Forgets the action that waits: the person went to another tab before it opened. */
  forget: () => void;
  /** Whether an action waits for the tab: it is newer than what the address asks for. */
  isWaiting: () => boolean;
}

export interface ProductsTitle extends ProductsTitleLink {
  importButtonRef: RefObject<HTMLButtonElement | null>;
  newButtonRef: RefObject<HTMLButtonElement | null>;
  report: (state: ProductsTabState) => void;
}

/** Null where the page is drawn without the tabs: it then draws the two actions on its own title line. */
export const ProductsTitleContext = createContext<ProductsTitle | null>(null);

export function productsTitleLink(): ProductsTitleLink {
  let run: ((action: ProductsTitleAction) => void) | null = null;
  let waiting: ProductsTitleAction | null = null;
  return {
    ask: (action) => {
      if (run) {
        run(action);
      } else {
        waiting = action;
      }
    },
    connect: (next) => {
      run = next;
      const action = waiting;
      waiting = null;
      if (action) {
        next(action);
      }
      return () => {
        if (run === next) {
          run = null;
        }
      };
    },
    forget: () => {
      waiting = null;
    },
    isWaiting: () => waiting !== null,
  };
}

/** The list the tab is about to open on, before its chunk arrives: the buttons must not show and go on Arquivados. */
function openingStatus(): ProductListStatus {
  const left = filterLeftAt("products");
  const archived =
    left === null
      ? readProductsLink(window.location.search).kind === "archived"
      : left === "archived";
  return archived ? "archived" : "active";
}

/** The title's side: the state the tab reports and the link its buttons ask through. */
export function useProductsTitle(): {
  tab: ProductsTabState;
  title: ProductsTitle;
} {
  const [tab, setTab] = useState<ProductsTabState>(() => ({
    loadingImport: false,
    status: openingStatus(),
  }));
  const [link] = useState(productsTitleLink);
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const title = useMemo<ProductsTitle>(
    () => ({
      ...link,
      ask: (action) => {
        // both actions belong to the active list
        setTab((current) => ({ ...current, status: "active" }));
        link.ask(action);
      },
      importButtonRef,
      newButtonRef,
      report: setTab,
    }),
    [link]
  );
  return { tab, title };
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
        <p className={SUPPORT_CLASS} id={IMPORT_OFFLINE_REASON_ID}>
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

/** Forgets the waiting action when the person leaves the tab it was waiting for. */
export function useForgetOutsideTab(
  title: ProductsTitle,
  inTab: boolean
): void {
  useEffect(() => {
    if (!inTab) {
      title.forget();
    }
  }, [inTab, title]);
}
