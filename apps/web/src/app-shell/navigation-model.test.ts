import {
  CLIENT_ERROR_OTHER_ROUTE_IDS,
  CLIENT_ERROR_ROUTE_IDS,
} from "@polaris/contracts/client-error-fields";
import { describe, expect, it } from "vitest";
import {
  ATTENTION_NAV_ITEM,
  addressWithTab,
  BOTTOM_BAR_IDS,
  bottomBarMark,
  documentTitle,
  entryPageFor,
  HELP_HREF,
  HELP_LABEL,
  inBottomBar,
  legacyAddress,
  listedTabs,
  menuItemsOf,
  NAV_ITEMS,
  namesTab,
  navGroups,
  openedTab,
  requestedTab,
  resolveRoute,
  SCREEN_TABS,
  SUBSCRIPTION_HREF,
  screenKeyOf,
  screenKeys,
  tabHref,
} from "./navigation-model";

describe("main menu", () => {
  it("lists the ten destinations in workflow order, each once, the Início first and Ajuda e contato last (map of navigation, § 1)", () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual([
      "Início",
      "Vender",
      "Histórico",
      "Estoque",
      "Produtos",
      "Clientes",
      "Resultado",
      "Despesas",
      "Configurações",
      "Ajuda e contato",
    ]);
    expect(new Set(NAV_ITEMS.map((item) => item.id)).size).toBe(10);
    expect(new Set(NAV_ITEMS.map((item) => item.href)).size).toBe(10);
  });

  it("groups the sidebar: Início alone, Vendas, Gestão, Financeiro, and Configurações with Ajuda e contato in the last group", () => {
    const groups = navGroups(NAV_ITEMS).map((group) => [
      group.label,
      group.items.map((item) => item.label),
    ]);
    expect(groups).toEqual([
      [null, ["Início"]],
      ["Vendas", ["Vender", "Histórico"]],
      ["Gestão", ["Estoque", "Produtos", "Clientes"]],
      ["Financeiro", ["Resultado", "Despesas"]],
      [null, ["Configurações", "Ajuda e contato"]],
    ]);
  });

  it("keeps Pendências in Vendas, after Histórico", () => {
    const groups = navGroups(menuItemsOf({ attention: true })).map((group) => [
      group.label,
      group.items.map((item) => item.label),
    ]);
    expect(groups[1]).toEqual([
      "Vendas",
      ["Vender", "Histórico", "Pendências"],
    ]);
  });

  it("on the phone, without the destinations of the bottom bar, keeps the labels of what is left", () => {
    const rest = menuItemsOf({ attention: true }).filter(
      (item) => !inBottomBar(item.id)
    );
    expect(
      navGroups(rest).map((group) => [
        group.label,
        group.items.map((item) => item.label),
      ])
    ).toEqual([
      ["Vendas", ["Pendências"]],
      ["Gestão", ["Produtos", "Clientes"]],
      ["Financeiro", ["Resultado", "Despesas"]],
      [null, ["Configurações", "Ajuda e contato"]],
    ]);
  });

  it("adds Pendências as the eleventh, after Histórico, only while there is a refused record", () => {
    expect(menuItemsOf({ attention: false })).toEqual(NAV_ITEMS);
    const items = menuItemsOf({ attention: true });
    expect(items.map((item) => item.label)).toEqual([
      "Início",
      "Vender",
      "Histórico",
      "Pendências",
      "Estoque",
      "Produtos",
      "Clientes",
      "Resultado",
      "Despesas",
      "Configurações",
      "Ajuda e contato",
    ]);
    expect(ATTENTION_NAV_ITEM.href).toBe("/attention");
    expect(NAV_ITEMS.some((item) => item.id === "attention")).toBe(false);
  });

  it("offers Despesas only to who can register an expense, and leaves the rest of the menu as it is", () => {
    const without = menuItemsOf({ attention: false, expenses: false });
    expect(without.map((item) => item.label)).toEqual(
      NAV_ITEMS.map((item) => item.label).filter(
        (label) => label !== "Despesas"
      )
    );
    expect(menuItemsOf({ attention: false, expenses: true })).toEqual(
      NAV_ITEMS
    );
    expect(
      navGroups(without)
        .find((group) => group.label === "Financeiro")
        ?.items.map((item) => item.label)
    ).toEqual(["Resultado"]);
  });

  it("uses the words of textos.md: Formas de receber, Pendências, never the old names", () => {
    const labels = [
      ...menuItemsOf({ attention: true }).map((item) => item.label),
      ...Object.values(SCREEN_TABS).flatMap((tabs) =>
        tabs.map((tab) => tab.label)
      ),
    ];
    expect(labels).toContain("Formas de receber");
    expect(labels).not.toContain("Perfis de pagamento");
    expect(labels).not.toContain("Operações que precisam de atenção");
  });

  it("the bottom bar of the phone is Início, Histórico, Vender (in the middle, with Mais the fifth) and Estoque; the rest is under Mais", () => {
    expect(
      BOTTOM_BAR_IDS.map(
        (id) => NAV_ITEMS.find((item) => item.id === id)?.label
      )
    ).toEqual(["Início", "Histórico", "Vender", "Estoque"]);
  });

  it("marks Estoque on Produtos and Clientes, and Mais on Pendências, Resultado, Despesas, Configurações and Ajuda e contato", () => {
    expect(
      Object.fromEntries(
        menuItemsOf({ attention: true }).map((item) => [
          item.id,
          bottomBarMark(item.id),
        ])
      )
    ).toEqual({
      attention: "more",
      customers: "inventory",
      dashboard: "more",
      expenses: "more",
      help: "more",
      history: "history",
      home: "home",
      inventory: "inventory",
      products: "inventory",
      sale: "sale",
      settings: "more",
    });
  });

  it("points every menu item at a route that exists, current on its own screen", () => {
    for (const item of menuItemsOf({ attention: true })) {
      const route = resolveRoute(item.href);
      expect(route.kind).toBe("page");
      if (route.kind === "page") {
        expect(route.navId).toBe(item.id);
      }
    }
  });
});

describe("tabs", () => {
  it("gives Produtos, Resultado, Configurações and Minha conta their tabs, in order", () => {
    expect(
      Object.fromEntries(
        Object.entries(SCREEN_TABS).map(([screen, tabs]) => [
          screen,
          tabs.map((tab) => tab.label),
        ])
      )
    ).toEqual({
      account: ["Senha", "Aparelhos"],
      dashboard: ["Resultado", "Metas"],
      products: ["Produtos", "Categorias"],
      settings: [
        "Formas de receber",
        "Catálogo público",
        "Estoque",
        "Assinatura",
        "Seus dados",
      ],
    });
  });

  it("opens the tab of `aba`, or the first one for none or an unknown one", () => {
    expect(requestedTab("products", "").value).toBe("produtos");
    expect(requestedTab("products", "?aba=categorias").value).toBe(
      "categorias"
    );
    expect(requestedTab("products", "?aba=metas").value).toBe("produtos");
    expect(requestedTab("account", "?aba=aparelhos&x=1").value).toBe(
      "aparelhos"
    );
    expect(requestedTab("settings", "?aba=senha").value).toBe(
      "formas-de-receber"
    );
    expect(requestedTab("dashboard", "?aba=despesas").value).toBe("resultado");
  });

  it("rewrites the address for a value that is no tab, and for a tab this person does not have", () => {
    const has = ["formas-de-receber", "catalogo-publico", "assinatura"];
    // none, or a tab that is there: the address already says it
    expect(openedTab("settings", "", has)).toEqual({
      rewrite: false,
      value: "formas-de-receber",
    });
    expect(openedTab("settings", "?aba=assinatura", has)).toEqual({
      rewrite: false,
      value: "assinatura",
    });
    // `?aba=xyz` names no tab: the first one opens and the address says so
    expect(openedTab("settings", "?aba=xyz", has)).toEqual({
      rewrite: true,
      value: "formas-de-receber",
    });
    expect(openedTab("settings", "?aba=", has).rewrite).toBe(true);
    // a tab of the screen that this person does not have (Seus dados without `organization:export`)
    expect(openedTab("settings", "?aba=seus-dados", has)).toEqual({
      rewrite: true,
      value: "formas-de-receber",
    });
    // Minha conta: Senha asked with only Aparelhos, the first one that is there opens
    expect(openedTab("account", "?aba=senha", ["aparelhos"])).toEqual({
      rewrite: true,
      value: "aparelhos",
    });
    expect(openedTab("account", "", ["senha", "aparelhos"]).rewrite).toBe(
      false
    );
    // the goals link of the Início wins over `aba`; the Resultado rewrites that one itself
    const result = ["resultado", "metas"];
    expect(openedTab("dashboard", "?meta=nova", result)).toEqual({
      rewrite: false,
      value: "metas",
    });
    expect(openedTab("dashboard", "?meta=nova&aba=xyz", result).rewrite).toBe(
      true
    );
    expect(
      openedTab("dashboard", "?meta=nova&aba=despesas", result).rewrite
    ).toBe(true);
    // a tab of another screen is no tab here
    expect(openedTab("products", "?aba=metas", ["produtos"]).rewrite).toBe(
      true
    );
  });

  it("opens Metas for the two links of the Início, over any `aba` (AC-13)", () => {
    expect(requestedTab("dashboard", "?meta=nova").value).toBe("metas");
    expect(requestedTab("dashboard", "?meta=lista&aba=despesas").value).toBe(
      "metas"
    );
    expect(requestedTab("dashboard", "?meta=outra").value).toBe("resultado");
    // the parameter is the Resultado's only
    expect(requestedTab("products", "?meta=nova").value).toBe("produtos");
  });

  it("writes the tab into an address, the first one as no `aba`, keeping the rest", () => {
    expect(addressWithTab("/dashboard?x=1#topo", "dashboard", "metas")).toBe(
      "/dashboard?x=1&aba=metas#topo"
    );
    expect(
      addressWithTab("/dashboard?aba=metas&x=1", "dashboard", "resultado")
    ).toBe("/dashboard?x=1");
    expect(tabHref("account", "senha")).toBe("/conta");
    expect(tabHref("account", "aparelhos")).toBe("/conta?aba=aparelhos");
    expect(tabHref("settings", "assinatura")).toBe(
      "/configuracoes?aba=assinatura"
    );
    expect(tabHref("settings", "formas-de-receber")).toBe("/configuracoes");
    expect(tabHref("products", "categorias")).toBe("/products?aba=categorias");
  });

  it("has one address for the Assinatura tab", () => {
    expect(SUBSCRIPTION_HREF).toBe("/configuracoes?aba=assinatura");
  });

  it("writes the first tab too when asked: on a phone, Configurações with no `aba` is the list", () => {
    expect(
      addressWithTab("/configuracoes", "settings", "formas-de-receber", true)
    ).toBe("/configuracoes?aba=formas-de-receber");
    expect(addressWithTab("/dashboard", "dashboard", "resultado", true)).toBe(
      "/dashboard?aba=resultado"
    );
  });

  it("says whether the address names a tab of the screen", () => {
    expect(namesTab("settings", "")).toBe(false);
    expect(namesTab("settings", "?aba=")).toBe(false);
    expect(namesTab("settings", "?aba=xyz")).toBe(false);
    expect(namesTab("settings", "?aba=formas-de-receber")).toBe(true);
    expect(namesTab("settings", "?x=1&aba=assinatura")).toBe(true);
    expect(namesTab("settings", "?aba=senha")).toBe(false);
    expect(namesTab("account", "?aba=senha")).toBe(true);
    expect(namesTab("settings", "?aba=resultado")).toBe(false);
  });
});

describe("Configurações on a phone", () => {
  it("is the list of its tabs, needing no connection, when the address names none", () => {
    for (const search of ["", "?aba=xyz", "?retorno=concluida"]) {
      expect(resolveRoute("/configuracoes", search, true)).toEqual({
        connectionForm: true,
        id: "settings",
        kind: "page",
        navId: "settings",
        onlineOnly: false,
        screen: "settings",
        title: "Configurações da loja",
      });
    }
  });

  it("opens the tab the address names, as it does from 760 px", () => {
    expect(
      resolveRoute("/configuracoes", "?aba=formas-de-receber", true)
    ).toMatchObject({ id: "payment-profiles", onlineOnly: true });
    expect(
      resolveRoute("/configuracoes", "?aba=assinatura", true)
    ).toMatchObject({ id: "subscription", title: "Assinatura" });
  });

  it("opens the first tab from 760 px with no tab named, as before", () => {
    expect(resolveRoute("/configuracoes", "", false)).toMatchObject({
      id: "payment-profiles",
      onlineOnly: true,
    });
  });

  it("changes nothing in the other screens with tabs", () => {
    expect(resolveRoute("/dashboard", "", true)).toMatchObject({
      id: "dashboard",
    });
    expect(resolveRoute("/products", "", true)).toMatchObject({
      id: "products",
    });
  });
});

describe("listedTabs", () => {
  const values = (list: ReturnType<typeof listedTabs>) =>
    list.map((tab) => [tab.value, tab.reserved]);

  it("lists the tabs this person has, in the order of the screen", () => {
    expect(
      values(listedTabs("settings", ["seus-dados", "formas-de-receber"]))
    ).toEqual([
      ["formas-de-receber", false],
      ["seus-dados", false],
    ]);
  });

  it("holds the place of a reserved tab before its neighbour, and drops it once it is a tab of the person", () => {
    expect(values(listedTabs("account", ["aparelhos"], ["senha"]))).toEqual([
      ["senha", true],
      ["aparelhos", false],
    ]);
    expect(
      values(listedTabs("account", ["senha", "aparelhos"], ["senha"]))
    ).toContainEqual(["senha", false]);
    expect(values(listedTabs("account", ["aparelhos"]))).not.toContainEqual([
      "senha",
      true,
    ]);
  });
});

describe("the addresses of the screens that became tabs (map § 6)", () => {
  it("open their tab", () => {
    expect(
      Object.fromEntries(
        [
          "/categories",
          "/payment-profiles",
          "/public-catalog",
          "/devices",
          "/subscription",
          "/conta/seguranca",
        ].map((path) => [path, legacyAddress(path, "", "")])
      )
    ).toEqual({
      "/categories": "/products?aba=categorias",
      "/conta/seguranca": "/conta",
      "/devices": "/conta?aba=aparelhos",
      "/payment-profiles": "/configuracoes",
      "/public-catalog": "/configuracoes?aba=catalogo-publico",
      "/subscription": "/configuracoes?aba=assinatura",
    });
  });

  it("take the tabs that moved to Minha conta, from where they were in Configurações, with the rest of the query and the hash", () => {
    expect(legacyAddress("/configuracoes", "?aba=senha", "")).toBe("/conta");
    expect(legacyAddress("/configuracoes", "?aba=aparelhos", "")).toBe(
      "/conta?aba=aparelhos"
    );
    expect(legacyAddress("/configuracoes", "?aba=aparelhos&x=1", "#topo")).toBe(
      "/conta?aba=aparelhos&x=1#topo"
    );
    expect(legacyAddress("/configuracoes", "?aba=senha", "", true)).toBe(
      "/conta"
    );
  });

  it("leave the tabs that stayed in Configurações, and the return of the checkout with them, where they are", () => {
    for (const search of [
      "",
      "?aba=assinatura",
      "?aba=assinatura&retorno=concluida",
      "?aba=assinatura&retorno=cancelada",
      "?aba=assinatura&retorno=expirada",
      "?aba=seus-dados",
    ]) {
      expect(legacyAddress("/configuracoes", search, "")).toBeNull();
    }
  });

  it("name the first tab of Configurações on a phone, where the address without a tab is its list", () => {
    expect(legacyAddress("/payment-profiles", "", "", true)).toBe(
      "/configuracoes?aba=formas-de-receber"
    );
    expect(legacyAddress("/payment-profiles", "", "", false)).toBe(
      "/configuracoes"
    );
    expect(legacyAddress("/categories", "", "", true)).toBe(
      "/products?aba=categorias"
    );
    expect(legacyAddress("/subscription", "", "", true)).toBe(
      "/configuracoes?aba=assinatura"
    );
  });

  it("keep the rest of the query and the hash (the return of a checkout), with or without a trailing slash", () => {
    expect(
      legacyAddress("/subscription/", "?retorno=concluida", "#plano")
    ).toBe("/configuracoes?retorno=concluida&aba=assinatura#plano");
  });

  it("open Despesas for the address of the tab that left the Resultado, keeping the rest of the query and the hash", () => {
    expect(legacyAddress("/dashboard", "?aba=despesas", "")).toBe("/expenses");
    expect(
      legacyAddress("/dashboard/", "?aba=despesas&ver=categorias", "#topo")
    ).toBe("/expenses?ver=categorias#topo");
    expect(
      legacyAddress("/dashboard", "?ver=recorrentes&aba=despesas", "")
    ).toBe("/expenses?ver=recorrentes");
  });

  it("leave the Resultado alone: no `aba`, Metas, an unknown tab and the goals links of the Início", () => {
    for (const search of [
      "",
      "?aba=metas",
      "?aba=resultado",
      "?aba=xyz",
      "?meta=nova&aba=despesas",
      "?meta=lista&aba=despesas",
    ]) {
      expect(legacyAddress("/dashboard", search, ""), search).toBeNull();
    }
    expect(legacyAddress("/expenses", "?ver=categorias", "")).toBeNull();
  });

  it("leave every other address alone", () => {
    for (const path of [
      "/",
      "/products",
      "/sales/customer",
      "/toString",
      "/__proto__",
    ]) {
      expect(legacyAddress(path, "", "")).toBeNull();
    }
  });

  it("are no route of their own any more, and `/sales/customer` is gone (the 404 of the shell)", () => {
    for (const path of [
      "/categories",
      "/devices",
      "/subscription",
      "/conta/seguranca",
      "/sales/customer",
    ]) {
      expect(resolveRoute(path).kind).toBe("not-found");
    }
  });
});

describe("resolveRoute", () => {
  it("opens the Início at the root, and the sale at /sales", () => {
    expect(resolveRoute("/")).toEqual({
      connectionForm: true,
      id: "home",
      kind: "page",
      navId: "home",
      // offline it shows the device's copy, or says per block what waits for the connection (§ 7.4)
      onlineOnly: false,
      screen: "home",
      title: "Início",
    });
    expect(resolveRoute("/sales")).toMatchObject({
      id: "sale",
      kind: "page",
      navId: "sale",
      title: "Nova venda",
    });
  });

  it("keeps the history current on the sale detail", () => {
    expect(resolveRoute("/sales/detail")).toMatchObject({
      id: "sale-detail",
      navId: "history",
    });
  });

  it("opens the period result at /dashboard, titled Resultado, and names a tab by its own name", () => {
    expect(resolveRoute("/dashboard")).toEqual({
      connectionForm: true,
      id: "dashboard",
      kind: "page",
      navId: "dashboard",
      onlineOnly: false,
      screen: "dashboard",
      title: "Resultado",
    });
    expect(resolveRoute("/dashboard", "?aba=metas")).toMatchObject({
      id: "dashboard",
      navId: "dashboard",
      screen: "dashboard",
      title: "Metas",
    });
    expect(resolveRoute("/configuracoes")).toMatchObject({
      id: "payment-profiles",
      navId: "settings",
      screen: "settings",
      title: "Configurações da loja",
    });
    expect(resolveRoute("/conta")).toMatchObject({
      id: "account-security",
      navId: null,
      screen: "account",
      title: "Minha conta",
    });
  });

  it("gives the Assinatura its behavior offline: no form, loads by itself on the return (AS-8)", () => {
    expect(resolveRoute("/configuracoes", "?aba=assinatura")).toEqual({
      connectionForm: false,
      id: "subscription",
      kind: "page",
      navId: "settings",
      onlineOnly: true,
      screen: "settings",
      title: "Assinatura",
    });
  });

  it("marks the screens and tabs that work only online, and not the ones that work from the device (U-54)", () => {
    for (const [path, search] of [
      ["/configuracoes", ""],
      ["/configuracoes", "?aba=catalogo-publico"],
      ["/conta", ""],
      ["/configuracoes", "?aba=assinatura"],
      ["/expenses", ""],
      ["/products", "?aba=categorias"],
      ["/sales/detail", ""],
    ] as const) {
      expect(resolveRoute(path, search)).toMatchObject({ onlineOnly: true });
    }
    for (const [path, search] of [
      ["/", ""],
      ["/sales", ""],
      ["/sales/history", ""],
      ["/inventory", ""],
      ["/products", ""],
      ["/customers", ""],
      ["/dashboard", ""],
      ["/dashboard", "?aba=metas"],
      ["/conta", "?aba=aparelhos"],
    ] as const) {
      expect(resolveRoute(path, search)).toMatchObject({ onlineOnly: false });
    }
  });

  it("tells the connection notice which online-only screens hold a form to type in", () => {
    for (const [path, search] of [
      ["/expenses", ""],
      ["/products", "?aba=categorias"],
    ] as const) {
      expect(resolveRoute(path, search)).toMatchObject({
        connectionForm: true,
      });
    }
    // the catalog and Formas de receber declare their form once they loaded; the sale detail is read first
    for (const [path, search] of [
      ["/configuracoes", ""],
      ["/configuracoes", "?aba=formas-de-receber"],
      ["/configuracoes", "?aba=catalogo-publico"],
      ["/sales/detail", ""],
    ] as const) {
      expect(resolveRoute(path, search)).toMatchObject({
        connectionForm: false,
      });
    }
  });

  it("opens Ajuda e contato inside the shell, working offline, as the last item of the menu, after Configurações", () => {
    expect(HELP_HREF).toBe("/ajuda");
    expect(resolveRoute("/ajuda")).toEqual({
      connectionForm: true,
      id: "help",
      kind: "page",
      navId: "help",
      onlineOnly: false,
      screen: "help",
      title: "Ajuda e contato",
    });
    expect(resolveRoute("/ajuda/").kind).toBe("page");
    expect(HELP_LABEL).toBe("Ajuda e contato");
    expect(NAV_ITEMS.at(-1)).toMatchObject({
      group: null,
      href: HELP_HREF,
      id: "help",
      label: HELP_LABEL,
    });
    expect(NAV_ITEMS.at(-2)?.id).toBe("settings");
    expect(menuItemsOf({ attention: true }).map((item) => item.href)).toContain(
      HELP_HREF
    );
    // "Mais" carries the mark on this page, as on every page that is no destination of the bar
    expect(bottomBarMark("help")).toBe("more");
  });

  it("ignores trailing slashes", () => {
    expect(resolveRoute("/inventory/")).toMatchObject({ id: "inventory" });
    expect(resolveRoute("/sales/history//")).toMatchObject({
      id: "sale-history",
    });
  });

  it("answers not-found for unknown paths and inherited object keys", () => {
    for (const path of [
      "/nope",
      "/sales/unknown",
      "/Inventory",
      "/constructor",
      "/__proto__",
      "/toString",
    ]) {
      expect(resolveRoute(path).kind).toBe("not-found");
    }
  });
});

describe("documentTitle", () => {
  it("appends the product name", () => {
    expect(documentTitle("Estoque")).toBe("Estoque · Polaris");
  });
});

describe("the sign-in route", () => {
  it("is recognised with or without a trailing slash, and only exactly", () => {
    expect(entryPageFor("/entrar")).toBe("sign-in");
    expect(entryPageFor("/entrar/")).toBe("sign-in");
    for (const path of ["/", "/entrar/x", "/entrarr", "/sales", "/ENTRAR"]) {
      expect(entryPageFor(path)).toBeNull();
    }
  });

  it("has the password pages beside it, each by its exact path (ADR 0100)", () => {
    expect(entryPageFor("/criar-conta")).toBe("sign-up");
    expect(entryPageFor("/esqueci-a-senha")).toBe("forgot-password");
    expect(entryPageFor("/redefinir-senha")).toBe("reset-password");
    expect(entryPageFor("/confirmar-email")).toBe("confirm-email");
    expect(entryPageFor("/desbloquear")).toBe("unlock");
    for (const path of ["/redefinir-senha/abc", "/toString", "/__proto__"]) {
      expect(entryPageFor(path)).toBeNull();
    }
    expect(resolveRoute("/conta", "?aba=senha")).toMatchObject({
      id: "account-security",
      kind: "page",
    });
  });

  it("is not a page of the shell: it has no menu and no organization", () => {
    expect(resolveRoute("/entrar").kind).toBe("not-found");
  });
});

describe("the screen key of an error report", () => {
  const others: readonly string[] = CLIENT_ERROR_OTHER_ROUTE_IDS;
  const shellRouteIds: string[] = CLIENT_ERROR_ROUTE_IDS.filter(
    (id) => !others.includes(id)
  );
  const shellPaths = [
    ...NAV_ITEMS.map((item) => item.href),
    ATTENTION_NAV_ITEM.href,
    "/sales/detail",
  ];
  const tabAddresses = (
    Object.entries(SCREEN_TABS) as [
      keyof typeof SCREEN_TABS,
      (typeof SCREEN_TABS)[keyof typeof SCREEN_TABS],
    ][]
  ).flatMap(([screen, tabs]) =>
    tabs.map((tab) => ({
      expected: `${screen}:${tab.value}`,
      href: tabHref(screen, tab.value),
    }))
  );

  function keyOfHref(href: string): string | null {
    const [pathname = "", query] = href.split("?");
    return screenKeyOf(pathname, query === undefined ? "" : `?${query}`);
  }

  it("is the list of the contract without the ids that are no screen of the shell, same length", () => {
    expect(screenKeys()).toEqual([...shellRouteIds].sort());
    expect(screenKeys()).toHaveLength(shellRouteIds.length);
  });

  it("gives a key of the list for every path of the shell", () => {
    for (const path of shellPaths) {
      expect(shellRouteIds, path).toContain(screenKeyOf(path));
    }
  });

  it("gives the key of its own tab, from the list, for every tab of every screen with tabs", () => {
    expect(tabAddresses.length).toBeGreaterThan(0);
    for (const { expected, href } of tabAddresses) {
      expect(keyOfHref(href), href).toBe(expected);
      expect(shellRouteIds, href).toContain(expected);
    }
  });

  it("names the list of Configurações on a phone apart from its first tab, and every tab by its own name", () => {
    expect(screenKeyOf("/configuracoes", "", true)).toBe("settings:lista");
    expect(screenKeyOf("/configuracoes", "", false)).toBe(
      "settings:formas-de-receber"
    );
    expect(screenKeyOf("/configuracoes", "?aba=formas-de-receber", true)).toBe(
      "settings:formas-de-receber"
    );
    expect(screenKeyOf("/conta", "?aba=aparelhos", true)).toBe(
      "account:aparelhos"
    );
    expect(screenKeyOf("/conta", "", true)).toBe("account:senha");
    expect(screenKeyOf("/sales", "", true)).toBe("sale");
  });

  it("reaches every key of the list from some address of the shell", () => {
    const reached = new Set<string | null>([
      ...shellPaths.map((path) => screenKeyOf(path)),
      ...tabAddresses.map(({ href }) => keyOfHref(href)),
      screenKeyOf("/configuracoes", "", true),
    ]);
    expect([...reached].sort()).toEqual([...shellRouteIds].sort());
  });

  it("is the first tab for an address with no or an unknown tab, and null outside the shell", () => {
    expect(screenKeyOf("/products")).toBe("products:produtos");
    expect(screenKeyOf("/products", "?aba=xyz")).toBe("products:produtos");
    expect(screenKeyOf("/dashboard", "?meta=nova")).toBe("dashboard:metas");
    expect(screenKeyOf("/products/")).toBe("products:produtos");
    expect(screenKeyOf("/vendas/123")).toBeNull();
    expect(screenKeyOf("/entrar")).toBeNull();
  });
});
