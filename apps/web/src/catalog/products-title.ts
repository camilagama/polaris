import {
  createContext,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { filterLeftAt } from "../lib/list-return";
import type { ProductListStatus } from "./product-list";
import { readProductsLink } from "./products-link-model";

/* How the two actions on the title of Produtos, above the tabs, reach the dialogs that live in the tab. */

export type ProductsTitleAction = "import" | "new";

// Module state, as the lazy tab itself: `React.lazy` keeps a failed import until "Tentar novamente"
let tabFailed = false;
let onTabFailed: (() => void) | null = null;

/** The import of the tab Produtos, telling the title when it does not arrive. */
export function watchProductsTab<Module>(
  load: () => Promise<Module>
): () => Promise<Module> {
  return () => {
    tabFailed = false;
    return load().catch((error: unknown) => {
      tabFailed = true;
      onTabFailed?.();
      throw error;
    });
  };
}

interface ProductsTabState {
  loadingImport: boolean;
  status: ProductListStatus;
}

/** What the title above the tabs and the tab Produtos say to each other. */
interface ProductsTitleLink {
  /**
   * Runs the action in the tab and returns true; otherwise keeps it until the tab connects (its chunk may still be
   * coming), unless the chunk failed.
   */
  ask: (action: ProductsTitleAction) => boolean;
  /** The tab takes the actions from here on, with the one that was waiting; returns how to stop. */
  connect: (run: (action: ProductsTitleAction) => void) => () => void;
  /** Forgets the action that waits: the person went to another tab, or the tab did not download. */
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
        return true;
      }
      if (!tabFailed) {
        waiting = action;
      }
      return false;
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
        const ran = link.ask(action);
        const importWaits = action === "import" && link.isWaiting();
        // both actions belong to the active list; an import that waits for the tab is already on its way
        setTab((current) => ({
          loadingImport: ran ? current.loadingImport : importWaits,
          status: "active",
        }));
        return ran;
      },
      forget: () => {
        if (link.isWaiting()) {
          link.forget();
          setTab((current) => ({ ...current, loadingImport: false }));
        }
      },
      importButtonRef,
      newButtonRef,
      report: setTab,
    }),
    [link]
  );
  useEffect(() => {
    onTabFailed = title.forget;
    return () => {
      onTabFailed = null;
    };
  }, [title]);
  return { tab, title };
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
