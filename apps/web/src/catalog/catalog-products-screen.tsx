import { useCallback } from "react";
import { lazyScreen } from "../app-shell/lazy-screen";
import {
  type OpenScreenTab,
  ScreenTabs,
  type TabPanel,
} from "../app-shell/screen-tabs";
import { useRuntimeSnapshot } from "../offline/runtime/runtime-context";
import { ProductsActions } from "./products-page-parts";
import {
  type ProductsTitle,
  type ProductsTitleAction,
  ProductsTitleContext,
  useForgetOutsideTab,
  useProductsTitle,
  watchProductsTab,
} from "./products-title";
import { REGISTRY_LIST_WIDTH } from "./screen-parts";

const PRODUCTS_TAB = "produtos";

/** Each tab is its own chunk, as each screen was. */
const PANELS: readonly TabPanel[] = [
  {
    Screen: lazyScreen(
      watchProductsTab(() =>
        import("./products-page").then((module) => ({
          default: module.ProductsPage,
        }))
      )
    ),
    value: PRODUCTS_TAB,
  },
  {
    Screen: lazyScreen(() =>
      import("./categories-page").then((module) => ({
        default: module.CategoriesPage,
      }))
    ),
    value: "categorias",
  },
];

/** The two actions above the tabs: from Categorias each one opens the tab Produtos first, then its dialog there. */
function TabsTitleActions({
  loadingImport,
  select,
  title,
  value,
}: OpenScreenTab & { loadingImport: boolean; title: ProductsTitle }) {
  const snapshot = useRuntimeSnapshot();
  const inTab = value === PRODUCTS_TAB;
  useForgetOutsideTab(title, inTab);
  const open = useCallback(
    (action: ProductsTitleAction) => {
      if (!inTab) {
        select(PRODUCTS_TAB);
      }
      title.ask(action);
    },
    [inTab, select, title]
  );
  const handleImport = useCallback(() => open("import"), [open]);
  const handleNew = useCallback(() => open("new"), [open]);
  return (
    <ProductsActions
      buttonRef={title.newButtonRef}
      importButtonRef={title.importButtonRef}
      isOffline={snapshot?.phase === "ready" && !snapshot.online}
      loadingImport={loadingImport}
      onImport={handleImport}
      onNew={handleNew}
    />
  );
}

/** Produtos, with the categories as its second tab (map of navigation, § 1; `/categories` opens that tab). */
export function CatalogProductsScreen() {
  const { tab, title } = useProductsTitle();
  const titleAction = useCallback(
    (open: OpenScreenTab) =>
      open.value === PRODUCTS_TAB && tab.status === "archived" ? null : (
        <TabsTitleActions
          {...open}
          loadingImport={tab.loadingImport}
          title={title}
        />
      ),
    [tab, title]
  );
  return (
    <ProductsTitleContext.Provider value={title}>
      <ScreenTabs
        label="Produtos e categorias"
        listClassName={REGISTRY_LIST_WIDTH}
        panels={PANELS}
        screen="products"
        title="Produtos"
        titleAction={titleAction}
      />
    </ProductsTitleContext.Provider>
  );
}
