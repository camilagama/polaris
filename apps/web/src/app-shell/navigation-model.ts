import { normalizePathname } from "../lib/pathname";

/** The destinations of the menu (the navigation map, § 1): ten, with Ajuda e contato last, and an eleventh, Pendências, while it has something. */
export type NavId =
  | "attention"
  | "customers"
  | "dashboard"
  | "expenses"
  | "help"
  | "history"
  | "home"
  | "inventory"
  | "products"
  | "sale"
  | "settings";

/** A screen of the shell: the one component a path opens; a screen with tabs holds several routes. */
export type ScreenId =
  | "account"
  | "attention"
  | "customers"
  | "dashboard"
  | "expenses"
  | "help"
  | "home"
  | "inventory"
  | "products"
  | "sale"
  | "sale-detail"
  | "sale-history"
  | "settings";

/** What is on screen: a screen, or the tab of one (each with its own behavior offline). */
export type RouteId =
  | "account-security"
  | "attention"
  | "categories"
  | "customers"
  | "dashboard"
  | "data-export"
  | "devices"
  | "expenses"
  | "help"
  | "home"
  | "inventory"
  | "payment-profiles"
  | "products"
  | "public-catalog"
  | "sale"
  | "sale-detail"
  | "sale-history"
  | "settings"
  | "stock-settings"
  | "subscription";

/** The group of the sidebar an item is in: Início and Configurações stand alone, with no label. */
export type NavGroup = "Financeiro" | "Gestão" | "Vendas" | null;

export interface NavItem {
  group: NavGroup;
  href: string;
  id: NavId;
  label: string;
}

/**
 * "Ajuda e contato" is the last item of the sidebar, beside Configurações, on the desktop and in "Mais" on the phone. It
 * is a page of the shell, so the offline copy opens it.
 */
export const HELP_HREF = "/ajuda";
export const HELP_LABEL = "Ajuda e contato";

/**
 * "Minha conta" holds what belongs to the person and holds in every store (Senha, Aparelhos): it opens from the menu of
 * the circle, not from the sidebar. Configurações, whose item keeps its name, holds what changes with the store.
 */
export const ACCOUNT_HREF = "/conta";
export const ACCOUNT_LABEL = "Minha conta";
export const SETTINGS_TITLE = "Configurações da loja";

/**
 * The ten destinations, in the order of the daily workflow, by group of the sidebar (map of navigation, § 1): Vendas
 * for what is sold, Gestão for what the store has, Financeiro for what it earns and spends. Clientes is a register, like
 * Produtos, as the bottom bar of the phone already treats it (`BOTTOM_BAR_AREA`). Configurações and Ajuda e contato
 * close the list, together in the last group, which has no label.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { group: null, href: "/", id: "home", label: "Início" },
  { group: "Vendas", href: "/sales", id: "sale", label: "Vender" },
  {
    group: "Vendas",
    href: "/sales/history",
    id: "history",
    label: "Histórico",
  },
  { group: "Gestão", href: "/inventory", id: "inventory", label: "Estoque" },
  { group: "Gestão", href: "/products", id: "products", label: "Produtos" },
  { group: "Gestão", href: "/customers", id: "customers", label: "Clientes" },
  {
    group: "Financeiro",
    href: "/dashboard",
    id: "dashboard",
    label: "Resultado",
  },
  { group: "Financeiro", href: "/expenses", id: "expenses", label: "Despesas" },
  {
    group: null,
    href: "/configuracoes",
    id: "settings",
    label: "Configurações",
  },
  { group: null, href: HELP_HREF, id: "help", label: HELP_LABEL },
];

/** The eleventh destination, only while this device has a refused record: after Histórico, in Vendas, with the count. */
export const ATTENTION_NAV_ITEM: NavItem = {
  group: "Vendas",
  href: "/attention",
  id: "attention",
  label: "Pendências",
};

/**
 * The menu in its order: Pendências only while there is a refused record, and gone when it is back to zero; Despesas
 * only for who can register an expense (`expense:create`, the capability the screen needs on the server).
 */
export function menuItemsOf(options: {
  attention: boolean;
  expenses?: boolean;
}): NavItem[] {
  const items = NAV_ITEMS.filter(
    (item) => item.id !== "expenses" || (options.expenses ?? true)
  );
  if (!options.attention) {
    return items;
  }
  items.splice(
    items.findIndex((item) => item.id === "history") + 1,
    0,
    ATTENTION_NAV_ITEM
  );
  return items;
}

/**
 * The destinations of the bottom bar of the phone, in order, before "Mais": Vender in the middle of the five (v7 § 3
 * item 12); every other item is under "Mais".
 */
export type BottomBarId = "history" | "home" | "inventory" | "sale";
export const BOTTOM_BAR_IDS: readonly BottomBarId[] = [
  "home",
  "history",
  "sale",
  "inventory",
];

export function inBottomBar(id: NavId): id is BottomBarId {
  return (BOTTOM_BAR_IDS as readonly NavId[]).includes(id);
}

/**
 * The destination of the bottom bar that carries the mark for a menu item: the item itself, or the one whose area it
 * is in (Estoque for Produtos and Clientes, map § 2). "more" for the items of no destination of the bar, which "Mais"
 * marks: Pendências, Resultado, Despesas, Configurações and Ajuda e contato.
 */
const BOTTOM_BAR_AREA: Readonly<Partial<Record<NavId, BottomBarId>>> = {
  customers: "inventory",
  products: "inventory",
};

export function bottomBarMark(id: NavId): BottomBarId | "more" {
  if (inBottomBar(id)) {
    return id;
  }
  return BOTTOM_BAR_AREA[id] ?? "more";
}

/** The items in their groups, in the order of the list; a group with no item is left out. */
export function navGroups(
  items: readonly NavItem[]
): { items: NavItem[]; label: NavGroup }[] {
  const groups: { items: NavItem[]; label: NavGroup }[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.label === item.group) {
      last.items.push(item);
    } else {
      groups.push({ items: [item], label: item.group });
    }
  }
  return groups;
}

/* -------------------------------------------------------------------------- */
/* Tabs                                                                       */
/* -------------------------------------------------------------------------- */

/** The tab is in the address (`?aba=`): a reload, a saved link and the copy offline open the same tab. */
const TAB_PARAMETER = "aba";

export type TabScreenId = "account" | "dashboard" | "products" | "settings";

export interface ScreenTab {
  label: string;
  route: RouteId;
  /** The value of `aba`; the first tab of a screen is the address without it. */
  value: string;
}

/** The tabs of each screen that has them, in order (map § 1). */
export const SCREEN_TABS: Readonly<Record<TabScreenId, readonly ScreenTab[]>> =
  {
    account: [
      { label: "Senha", route: "account-security", value: "senha" },
      { label: "Aparelhos", route: "devices", value: "aparelhos" },
    ],
    dashboard: [
      { label: "Resultado", route: "dashboard", value: "resultado" },
      { label: "Metas", route: "dashboard", value: "metas" },
    ],
    products: [
      { label: "Produtos", route: "products", value: "produtos" },
      { label: "Categorias", route: "categories", value: "categorias" },
    ],
    settings: [
      {
        label: "Formas de receber",
        route: "payment-profiles",
        value: "formas-de-receber",
      },
      {
        label: "Catálogo público",
        route: "public-catalog",
        value: "catalogo-publico",
      },
      { label: "Estoque", route: "stock-settings", value: "estoque" },
      { label: "Assinatura", route: "subscription", value: "assinatura" },
      { label: "Seus dados", route: "data-export", value: "seus-dados" },
    ],
  };

/**
 * The tab an address asks of a screen: its `aba` when it is one of the screen's tabs, else the first. On the
 * Resultado, `meta=nova` (the Início's "Definir meta") and the older `meta=lista` ask for Metas and win over `aba`.
 */
export function requestedTab(screen: TabScreenId, search: string): ScreenTab {
  const tabs = SCREEN_TABS[screen];
  const params = new URLSearchParams(search);
  const meta = params.get("meta");
  const value =
    screen === "dashboard" && (meta === "nova" || meta === "lista")
      ? "metas"
      : params.get(TAB_PARAMETER);
  return tabs.find((tab) => tab.value === value) ?? (tabs[0] as ScreenTab);
}

/**
 * The tab to draw among the ones this person has (`available`), and whether the address must be rewritten to say it:
 * the address asks for one this person does not have (Aparelhos without the offline runtime...) or names no tab of
 * the screen at all (`?aba=xyz`).
 */
export function openedTab(
  screen: TabScreenId,
  search: string,
  available: readonly string[]
): { rewrite: boolean; value: string } {
  const asked = requestedTab(screen, search).value;
  const named = new URLSearchParams(search).get(TAB_PARAMETER);
  // the first tab of the screen that this person has, in the order of the screen
  const first = SCREEN_TABS[screen].find((tab) =>
    available.includes(tab.value)
  )?.value;
  const value = available.includes(asked) ? asked : (first ?? asked);
  const unknown =
    named !== null && !SCREEN_TABS[screen].some((tab) => tab.value === named);
  return { rewrite: value !== asked || unknown, value };
}

export type ListedTab = ScreenTab & { reserved: boolean };

/**
 * The tabs to list, in the order of the screen: the ones this person has (`available`) and the `reserved` ones, whose
 * condition the server has not answered yet, held in their place so the tabs beside them do not move when it does.
 */
export function listedTabs(
  screen: TabScreenId,
  available: readonly string[],
  reserved: readonly string[] = []
): ListedTab[] {
  return SCREEN_TABS[screen].flatMap((tab): ListedTab[] => {
    if (available.includes(tab.value)) {
      return [{ ...tab, reserved: false }];
    }
    return reserved.includes(tab.value) ? [{ ...tab, reserved: true }] : [];
  });
}

/** Whether the address names one of the screen's tabs (`?aba=senha`); no `aba`, or one that is no tab, names none. */
export function namesTab(screen: TabScreenId, search: string): boolean {
  const named = new URLSearchParams(search).get(TAB_PARAMETER);
  return SCREEN_TABS[screen].some((tab) => tab.value === named);
}

/**
 * The path, query and hash of `href` with the tab written in; the first tab of the screen is no `aba` at all, unless
 * `explicit`: on a phone, Configurações with no `aba` is the list of its tabs, so its first tab has to be named.
 */
export function addressWithTab(
  href: string,
  screen: TabScreenId,
  value: string,
  explicit = false
): string {
  const url = new URL(href, "https://polaris.invalid");
  if (!explicit && SCREEN_TABS[screen][0]?.value === value) {
    url.searchParams.delete(TAB_PARAMETER);
  } else {
    url.searchParams.set(TAB_PARAMETER, value);
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/* -------------------------------------------------------------------------- */
/* Routes                                                                     */
/* -------------------------------------------------------------------------- */

interface RouteDefinition {
  /** The menu item shown as current; null keeps the menu without one. */
  navId: NavId | null;
  screen: ScreenId;
  title: string;
}

/** The sale detail is reached from the history, not from the menu, so the history stays the current item there. */
const ROUTES: Readonly<Record<string, RouteDefinition>> = {
  "/": { navId: "home", screen: "home", title: "Início" },
  "/ajuda": { navId: "help", screen: "help", title: HELP_LABEL },
  "/conta": { navId: null, screen: "account", title: ACCOUNT_LABEL },
  "/attention": {
    navId: "attention",
    screen: "attention",
    title: "Pendências",
  },
  "/configuracoes": {
    navId: "settings",
    screen: "settings",
    title: SETTINGS_TITLE,
  },
  "/customers": { navId: "customers", screen: "customers", title: "Clientes" },
  "/dashboard": { navId: "dashboard", screen: "dashboard", title: "Resultado" },
  "/expenses": { navId: "expenses", screen: "expenses", title: "Despesas" },
  "/inventory": { navId: "inventory", screen: "inventory", title: "Estoque" },
  "/products": { navId: "products", screen: "products", title: "Produtos" },
  "/sales": { navId: "sale", screen: "sale", title: "Nova venda" },
  "/sales/detail": {
    navId: "history",
    screen: "sale-detail",
    title: "Detalhe da venda",
  },
  "/sales/history": {
    navId: "history",
    screen: "sale-history",
    title: "Histórico de vendas",
  },
};

/**
 * The screens that became tabs (map § 6) keep their addresses for a saved link and for the copy on the device: each
 * opens its tab, with the rest of its query and its hash (the return of a checkout, `?retorno=`, goes on).
 */
const LEGACY_ADDRESSES: Readonly<
  Record<string, { path: string; screen: TabScreenId; tab: string }>
> = {
  "/categories": { path: "/products", screen: "products", tab: "categorias" },
  "/conta/seguranca": { path: ACCOUNT_HREF, screen: "account", tab: "senha" },
  "/devices": { path: ACCOUNT_HREF, screen: "account", tab: "aparelhos" },
  "/payment-profiles": {
    path: "/configuracoes",
    screen: "settings",
    tab: "formas-de-receber",
  },
  "/public-catalog": {
    path: "/configuracoes",
    screen: "settings",
    tab: "catalogo-publico",
  },
  "/subscription": {
    path: "/configuracoes",
    screen: "settings",
    tab: "assinatura",
  },
};

/** Where the tab Despesas of the Resultado was: its address opens the screen of Despesas, with the rest of the query. */
function expensesTabAddress(
  normalized: string,
  search: string,
  hash: string
): string | null {
  const params = new URLSearchParams(search);
  const meta = params.get("meta");
  const asksGoals = meta === "nova" || meta === "lista";
  if (
    normalized !== "/dashboard" ||
    params.get(TAB_PARAMETER) !== "despesas" ||
    asksGoals
  ) {
    return null;
  }
  params.delete(TAB_PARAMETER);
  const query = params.toString();
  return `/expenses${query ? `?${query}` : ""}${hash}`;
}

/** Where Senha and Aparelhos were, as tabs of Configurações: those addresses open Minha conta, with the rest of the query. */
function accountTabAddress(
  normalized: string,
  search: string,
  hash: string
): string | null {
  const named = new URLSearchParams(search).get(TAB_PARAMETER);
  const tab = SCREEN_TABS.account.find(
    (candidate) => candidate.value === named
  );
  if (normalized !== "/configuracoes" || !tab) {
    return null;
  }
  return addressWithTab(
    `${ACCOUNT_HREF}${search}${hash}`,
    "account",
    tab.value
  );
}

/** The address of the tab an old address opens (map § 6), or null for any other address. */
export function legacyAddress(
  pathname: string,
  search: string,
  hash: string,
  phone = false
): string | null {
  const normalized = normalizePathname(pathname);
  const moved =
    expensesTabAddress(normalized, search, hash) ??
    accountTabAddress(normalized, search, hash);
  if (moved) {
    return moved;
  }
  const target = Object.hasOwn(LEGACY_ADDRESSES, normalized)
    ? LEGACY_ADDRESSES[normalized]
    : undefined;
  if (!target) {
    return null;
  }
  return addressWithTab(
    `${target.path}${search}${hash}`,
    target.screen,
    target.tab,
    phone && target.screen === "settings"
  );
}

/** The address of a tab, for a link from another screen. */
export function tabHref(screen: TabScreenId, value: string): string {
  const path = Object.entries(ROUTES).find(
    ([, route]) => route.screen === screen
  )?.[0];
  return addressWithTab(path ?? "/", screen, value);
}

export const SUBSCRIPTION_HREF = tabHref("settings", "assinatura");

/**
 * Screens that read and save on the server and have no copy on the device: offline they cannot work, so the
 * state chip says that instead of "tudo guardado neste aparelho" (U-54). The ones that work from the device
 * (sale, history, stock, products, customers, result, and the Início, which shows the device's copy of its figures
 * or says per block what waits for the connection) are not here.
 */
const ONLINE_ONLY_ROUTES: readonly RouteId[] = [
  "account-security",
  "categories",
  "data-export",
  "expenses",
  "payment-profiles",
  "public-catalog",
  "sale-detail",
  "stock-settings",
  "subscription",
];

/**
 * Online-only screens that show nothing to type until they load: offline, the connection notice says the
 * screen loads by itself instead of "o que você digitou fica aqui". The public catalog and Formas de receber
 * declare their form once they loaded (`useConnectionNoticeForm`). Categorias and Despesas are not listed and
 * declare theirs too: the route's sentence stands for them only until the screen mounts.
 */
const ONLINE_ONLY_WITHOUT_FORM: readonly RouteId[] = [
  "payment-profiles",
  "public-catalog",
  "sale-detail",
  "stock-settings",
  // never a plan of before (AS-8): offline it shows nothing, and loads by itself on the return
  "subscription",
];

export type ResolvedRoute =
  | { kind: "not-found"; title: string }
  | {
      /** For the connection notice of an online-only screen: whether it holds a form to type in. */
      connectionForm: boolean;
      /** The screen, or the tab of the screen, on screen. */
      id: RouteId;
      kind: "page";
      navId: NavId | null;
      onlineOnly: boolean;
      screen: ScreenId;
      title: string;
    };

function isTabScreen(screen: ScreenId): screen is TabScreenId {
  return Object.hasOwn(SCREEN_TABS, screen);
}

/**
 * Maps a location (its pathname, and its query for the tab) to a page, or to the not-found page. On a phone,
 * Configurações with no tab named is the list of its tabs: a screen of its own that needs no connection, not the
 * first tab.
 */
export function resolveRoute(
  pathname: string,
  search = "",
  phone = false
): ResolvedRoute {
  const normalized = normalizePathname(pathname);
  const route = Object.hasOwn(ROUTES, normalized)
    ? ROUTES[normalized]
    : undefined;
  if (!route) {
    return { kind: "not-found", title: "Página não encontrada" };
  }
  let id = route.screen as RouteId;
  let { title } = route;
  if (phone && route.screen === "settings" && !namesTab("settings", search)) {
    id = "settings";
  } else if (isTabScreen(route.screen)) {
    const tab = requestedTab(route.screen, search);
    id = tab.route;
    // the first tab is the screen itself; another one names the page by its own name
    if (tab !== SCREEN_TABS[route.screen][0]) {
      title = tab.label;
    }
  }
  return {
    connectionForm: !ONLINE_ONLY_WITHOUT_FORM.includes(id),
    id,
    kind: "page",
    navId: route.navId,
    onlineOnly: ONLINE_ONLY_ROUTES.includes(id),
    screen: route.screen,
    title,
  };
}

const SETTINGS_LIST_KEY = "settings:lista";

/**
 * The screen on display as the report of an error names it (`routeId` of `@polaris/contracts/client-error`): the
 * screen of `ROUTES`, and for a screen with tabs `screen:tab`, by the tab the address asks. Null outside the shell.
 */
export function screenKeyOf(
  pathname: string,
  search = "",
  phone = false
): string | null {
  const normalized = normalizePathname(pathname);
  const route = Object.hasOwn(ROUTES, normalized)
    ? ROUTES[normalized]
    : undefined;
  if (!route) {
    return null;
  }
  if (phone && route.screen === "settings" && !namesTab("settings", search)) {
    return SETTINGS_LIST_KEY;
  }
  return isTabScreen(route.screen)
    ? `${route.screen}:${requestedTab(route.screen, search).value}`
    : route.screen;
}

/** Every key `screenKeyOf` gives, sorted: each screen of `ROUTES`, each tab of a screen with tabs, and the list of Configurações on a phone. */
export function screenKeys(): string[] {
  return [
    ...Object.values(ROUTES).flatMap(({ screen }) =>
      isTabScreen(screen)
        ? SCREEN_TABS[screen].map((tab) => `${screen}:${tab.value}`)
        : [screen]
    ),
    SETTINGS_LIST_KEY,
  ].sort();
}

/**
 * The pages of the sign-in group (ADR 0100): outside the shell, no menu, no organization, so they are
 * not among the routes above. All but `/desbloquear` show the challenge, under their own CSP.
 */
export type EntryPageId =
  | "confirm-email"
  | "forgot-password"
  | "reset-password"
  | "sign-in"
  | "sign-up"
  | "unlock";

const ENTRY_PAGES: Readonly<Record<string, EntryPageId>> = {
  "/confirmar-email": "confirm-email",
  "/criar-conta": "sign-up",
  "/desbloquear": "unlock",
  "/entrar": "sign-in",
  "/esqueci-a-senha": "forgot-password",
  "/redefinir-senha": "reset-password",
};

/** The sign-in page a pathname opens, or null. Exact paths only (a trailing slash is the same page). */
export function entryPageFor(pathname: string): EntryPageId | null {
  const normalized = normalizePathname(pathname);
  return Object.hasOwn(ENTRY_PAGES, normalized)
    ? (ENTRY_PAGES[normalized] ?? null)
    : null;
}

export function documentTitle(title: string): string {
  return `${title} · Polaris`;
}
