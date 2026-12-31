/// <reference lib="dom" />
import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  assertNoPageScroll,
  assertNothingClipped,
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { expectSamePlaces, placesOf } from "./same-place";
import { ORGANIZATION_ID, ORGANIZATIONS, serve } from "./shell-server";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * "Novo produto" and "Importar planilha" on the title line of `/products`, above the tabs, in Produtos and in
 * Categorias: where they are at each width, that the strip of tabs does not move, what each one opens from the other
 * tab, where the focus goes back to, the order of Tab, and the state with no connection. The real route, with its tabs.
 */
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const ONE_PIXEL = 1;
const PHONES = [
  { height: 740, width: 320 },
  { height: 740, width: 360 },
] as const;
const DESKS = [
  { height: 800, width: 760 },
  { height: 800, width: 1280 },
] as const;
const PHONE_AND_DESK = [PHONES[1], DESKS[1]] as const;
/** The chunk of the tab Produtos alone: the parts it shares with Categorias are another file. */
const PRODUCTS_CHUNK = /\/assets\/products-page-(?!parts)[^/]*\.js/;
/** The address of the tab Produtos, with nothing left of what the buttons asked. */
const ONLY_PRODUCTS = /\/products$/;
const LIST_STATUS = /"status":"(\w+)"/;
const IMPORT_REASON = "Importar planilha precisa de conexão.";

const TABS = ["Produtos", "Categorias"] as const;
const PATHS = {
  Categorias: "/products?aba=categorias",
  Produtos: "/products",
} as const;

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const product = (n: number, name: string, status: string) => ({
  archivedAt: status === "archived" ? STAMP : null,
  categoryId: null,
  createdAt: STAMP,
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-0000000000${n}`,
  name,
  organizationId: ORGANIZATION_ID,
  status,
  updatedAt: STAMP,
  version: 1,
});

const LISTS: Record<string, unknown[]> = {
  active: [product(21, "Camiseta azul", "active")],
  archived: [product(22, "Jaqueta antiga", "archived")],
};

/** A signed-in store whose lists are read from the server; `beforeList` holds the answer of the products. */
async function openScreen(
  page: Page,
  path: string,
  beforeList: Promise<void> = Promise.resolve()
) {
  await page.clock.setFixedTime(NOW);
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await page.route("**/rpc/**", (route) => route.abort("internetdisconnected"));
  await page.route("**/rpc/organization/listMine", (route) =>
    route.fulfill(rpc({ organizations: ORGANIZATIONS }))
  );
  await page.route("**/rpc/category/list", (route) =>
    route.fulfill(rpc({ categories: [] }))
  );
  await page.route("**/rpc/product/list", async (route: Route) => {
    const status = LIST_STATUS.exec(route.request().postData() ?? "")?.[1];
    await beforeList;
    await route.fulfill(rpc({ products: LISTS[status ?? "active"] ?? [] }));
  });
  await page.goto(path);
  await expect(heading(page)).toBeVisible();
}

const heading = (page: Page) =>
  page.getByRole("heading", { exact: true, level: 1, name: "Produtos" });
const strip = (page: Page) =>
  page.getByRole("tablist", { name: "Produtos e categorias" });
const tab = (page: Page, name: string) =>
  strip(page).getByRole("tab", { exact: true, name });
const newButton = (page: Page) =>
  page.getByRole("button", { exact: true, name: "Novo produto" });
const importButton = (page: Page) =>
  page.getByRole("button", { exact: true, name: "Importar planilha" });
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });
const statusTab = (page: Page, name: string) =>
  page
    .getByRole("tablist", { name: "Estado dos produtos" })
    .getByRole("tab", { exact: true, name });

/** The content of a tab is on screen: its state filter, which both draw before their list answers. */
const contentOf = (page: Page, name: (typeof TABS)[number]) =>
  page.getByRole("tablist", {
    name: name === "Produtos" ? "Estado dos produtos" : "Estado das categorias",
  });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error("sem caixa: o elemento não está na tela");
  }
  return {
    bottom: box.y + box.height,
    left: box.x,
    right: box.x + box.width,
    top: box.y,
    width: box.width,
  };
}

const partsOf = (page: Page) => ({
  "a faixa de abas": strip(page),
  "o título": heading(page),
});

async function expectNoSidewaysScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    ),
    "rolagem lateral"
  ).toBeLessThanOrEqual(0);
}

async function expectOnlyOnceAboveTheTabs(page: Page) {
  await expect(newButton(page)).toHaveCount(1);
  await expect(importButton(page)).toHaveCount(1);
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByText("Novo produto")).toHaveCount(0);
  await expect(panel.getByText("Importar planilha")).toHaveCount(0);
}

async function expectStackedOnThePhone(page: Page) {
  const [title, create, importing, tabs] = await Promise.all(
    [heading(page), newButton(page), importButton(page), strip(page)].map(boxOf)
  );
  expect(create?.top).toBeGreaterThanOrEqual(title?.bottom ?? Number.NaN);
  expect(importing?.top).toBeGreaterThanOrEqual(create?.bottom ?? Number.NaN);
  expect(tabs?.top).toBeGreaterThanOrEqual(importing?.bottom ?? Number.NaN);
  const content = await boxOf(page.getByRole("tabpanel"));
  for (const button of [create, importing]) {
    expect(
      Math.abs((button?.width ?? Number.NaN) - content.width)
    ).toBeLessThanOrEqual(ONE_PIXEL);
  }
}

for (const viewport of PHONES) {
  for (const name of TABS) {
    test(`${name} a ${viewport.width} px: título, Novo produto, Importar planilha e abas, nesta ordem, os dois na largura do conteúdo`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openScreen(page, PATHS[name]);
      await expect(contentOf(page, name)).toBeVisible();
      await expectOnlyOnceAboveTheTabs(page);
      await expectStackedOnThePhone(page);
      await expectNoSidewaysScroll(page);
    });
  }
}

for (const viewport of DESKS) {
  for (const name of TABS) {
    test(`${name} a ${viewport.width} px: os dois na linha do título, Importar planilha à esquerda, até a borda da lista`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openScreen(page, PATHS[name]);
      await expect(contentOf(page, name)).toBeVisible();
      await expectOnlyOnceAboveTheTabs(page);
      const title = await boxOf(heading(page));
      const create = await boxOf(newButton(page));
      const importing = await boxOf(importButton(page));
      const middle = (title.top + title.bottom) / 2;
      for (const button of [create, importing]) {
        expect(button.top).toBeLessThan(middle);
        expect(button.bottom).toBeGreaterThan(middle);
      }
      expect(importing.left).toBeGreaterThan(title.right);
      expect(create.left).toBeGreaterThan(importing.right);
      // the frame of the list; Categorias has none here, and its filter line has the same width
      const edge = await boxOf(
        name === "Produtos"
          ? page.getByRole("region", { name: "Produtos cadastrados" })
          : page.locator("[data-status-line]")
      );
      expect(Math.abs(create.right - edge.right)).toBeLessThanOrEqual(
        ONE_PIXEL
      );
    });
  }
}

for (const viewport of PHONE_AND_DESK) {
  test(`a ${viewport.width} px o título e as abas não andam: a aba baixando, a lista carregando, carregada e a troca de aba`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    let letChunk: () => void = () => undefined;
    let letList: () => void = () => undefined;
    const chunk = new Promise<void>((resolve) => {
      letChunk = resolve;
    });
    const list = new Promise<void>((resolve) => {
      letList = resolve;
    });
    let held = 0;
    await page.route(PRODUCTS_CHUNK, async (route) => {
      held += 1;
      await chunk;
      await route.continue();
    });
    await openScreen(page, "/products", list);
    await expect(newButton(page)).toBeVisible();
    await expect(contentOf(page, "Produtos")).toHaveCount(0);
    expect(held, "o arquivo da aba ficou preso").toBeGreaterThan(0);
    const start = await placesOf(partsOf(page));

    letChunk();
    await expect(contentOf(page, "Produtos")).toBeVisible();
    await expect(page.getByText("Camiseta azul")).toHaveCount(0);
    expectSamePlaces(
      "com a lista carregando",
      start,
      await placesOf(partsOf(page))
    );

    letList();
    await expect(page.getByText("Camiseta azul")).toBeVisible();
    expectSamePlaces(
      "com a lista na tela",
      start,
      await placesOf(partsOf(page))
    );

    for (const name of ["Categorias", "Produtos"] as const) {
      // biome-ignore lint/performance/noAwaitInLoops: one tab at a time
      await tab(page, name).click();
      await expect(contentOf(page, name)).toBeVisible();
      expectSamePlaces(`em ${name}`, start, await placesOf(partsOf(page)));
    }
  });
}

for (const viewport of PHONE_AND_DESK) {
  test(`de Categorias a ${viewport.width} px, Novo produto abre a aba Produtos com o cursor no nome e o foco volta ao botão`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openScreen(page, PATHS.Categorias);
    await expect(contentOf(page, "Categorias")).toBeVisible();
    const steps = await page.evaluate(() => history.length);
    const form = dialog(page, "Novo produto");
    const closings = [
      () => page.keyboard.press("Escape"),
      () => form.getByRole("button", { exact: true, name: "Fechar" }).click(),
    ];
    for (const close of closings) {
      // biome-ignore lint/performance/noAwaitInLoops: one way to close at a time
      await tab(page, "Categorias").click();
      await expect(contentOf(page, "Categorias")).toBeVisible();
      await newButton(page).click();
      await expect(form).toBeVisible();
      await expect(form.getByLabel("Nome do produto")).toBeFocused();
      await close();
      await expect(form).toHaveCount(0);
      await expect(newButton(page)).toBeFocused();
      await expect(tab(page, "Produtos")).toHaveAttribute(
        "aria-selected",
        "true"
      );
      await expect(statusTab(page, "Ativos")).toHaveAttribute(
        "aria-selected",
        "true"
      );
      await expect(page).toHaveURL(ONLY_PRODUCTS);
    }
    // on the phone each dialog has a step of its own while it is open
    if (viewport.width > 760) {
      expect(await page.evaluate(() => history.length)).toBe(steps);
    }
  });

  test(`de Categorias a ${viewport.width} px, Importar planilha abre a aba Produtos com a importação e o foco volta ao botão`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openScreen(page, PATHS.Categorias);
    await expect(contentOf(page, "Categorias")).toBeVisible();
    await importButton(page).click();
    const form = dialog(page, "Importar planilha");
    await expect(form).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await expect(importButton(page)).toBeFocused();
    await expect(tab(page, "Produtos")).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(page).toHaveURL(ONLY_PRODUCTS);
  });
}

test("um toque antes de a aba Produtos baixar não se perde: o diálogo abre quando ela chega", async ({
  page,
}) => {
  let letChunk: () => void = () => undefined;
  const chunk = new Promise<void>((resolve) => {
    letChunk = resolve;
  });
  await page.route(PRODUCTS_CHUNK, async (route) => {
    await chunk;
    await route.continue();
  });
  await openScreen(page, "/products");
  await newButton(page).click();
  await expect(contentOf(page, "Produtos")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  letChunk();
  const form = dialog(page, "Novo produto");
  await expect(form.getByLabel("Nome do produto")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(newButton(page)).toBeFocused();
});

test("um toque em Importar planilha antes de a aba baixar vence o ?novo=1 do endereço e mostra que está abrindo", async ({
  page,
}) => {
  let letChunk: () => void = () => undefined;
  const chunk = new Promise<void>((resolve) => {
    letChunk = resolve;
  });
  await page.route(PRODUCTS_CHUNK, async (route) => {
    await chunk;
    await route.continue();
  });
  await openScreen(page, "/products?novo=1");
  await importButton(page).click();
  await expect(importButton(page)).toHaveAttribute("aria-busy", "true");
  letChunk();
  await expect(dialog(page, "Importar planilha")).toBeVisible();
  // read from the markup: a dialog under another one is out of the accessibility tree
  await expect(page.locator('[role="dialog"]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);
  await expect(importButton(page)).toBeFocused();
  await expect(importButton(page)).not.toHaveAttribute("aria-busy", "true");
});

test("salvar um produto aberto a partir de Categorias diz o aviso de sempre na aba Produtos", async ({
  page,
}) => {
  await openScreen(page, PATHS.Categorias);
  await page.route("**/rpc/product/create", (route) =>
    route.fulfill(rpc(product(23, "Boné novo", "active")))
  );
  await expect(contentOf(page, "Categorias")).toBeVisible();
  await newButton(page).click();
  const form = dialog(page, "Novo produto");
  await form.getByLabel("Nome do produto").fill("Boné novo");
  await form.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(form).toHaveCount(0);
  await expect(
    page
      .getByRole("tabpanel")
      .getByRole("status")
      .filter({ hasText: "Boné novo" })
  ).toBeVisible();
});

for (const viewport of [PHONES[1], ...DESKS]) {
  test(`em Arquivados a ${viewport.width} px a linha do título não tem botões${viewport.width >= 760 ? " e nada abaixo se move" : ""}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openScreen(page, "/products");
    await expect(page.getByText("Camiseta azul")).toBeVisible();
    const below = {
      ...partsOf(page),
      "a busca": page.getByLabel("Buscar produto"),
      "o filtro de estado": contentOf(page, "Produtos"),
    };
    const active = await placesOf(below);
    await statusTab(page, "Arquivados").click();
    await expect(page.getByText("Jaqueta antiga")).toBeVisible();
    await expect(newButton(page)).toHaveCount(0);
    await expect(importButton(page)).toHaveCount(0);
    if (viewport.width >= 760) {
      expectSamePlaces("em Arquivados", active, await placesOf(below));
    }
    await tab(page, "Categorias").click();
    await expect(newButton(page)).toBeVisible();
  });
}

test("?arquivados=1 abre sem os botões também enquanto a aba baixa", async ({
  page,
}) => {
  let letChunk: () => void = () => undefined;
  const chunk = new Promise<void>((resolve) => {
    letChunk = resolve;
  });
  await page.route(PRODUCTS_CHUNK, async (route) => {
    await chunk;
    await route.continue();
  });
  await openScreen(page, "/products?arquivados=1");
  await expect(tab(page, "Produtos")).toBeVisible();
  await expect(newButton(page)).toHaveCount(0);
  letChunk();
  await expect(page.getByText("Jaqueta antiga")).toBeVisible();
  await expect(newButton(page)).toHaveCount(0);
});

const isFocused = (locator: Locator) => expect(locator).toBeFocused();

for (const viewport of PHONE_AND_DESK) {
  for (const name of TABS) {
    test(`Tab e Shift+Tab em ${name} a ${viewport.width} px: Novo produto, Importar planilha, a aba aberta e o conteúdo dela`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openScreen(page, PATHS[name]);
      await expect(contentOf(page, name)).toBeVisible();
      await newButton(page).focus();
      await page.keyboard.press("Tab");
      await isFocused(importButton(page));
      await page.keyboard.press("Tab");
      await isFocused(tab(page, name));
      await page.keyboard.press("Tab");
      // the panel itself is the first stop of the content of the tab
      await isFocused(page.getByRole("tabpanel"));
      await page.keyboard.press("Tab");
      await expect(page.getByRole("tabpanel").locator(":focus")).toHaveCount(1);
      await page.keyboard.press("Shift+Tab");
      await isFocused(page.getByRole("tabpanel"));
      await page.keyboard.press("Shift+Tab");
      await isFocused(tab(page, name));
      await page.keyboard.press("Shift+Tab");
      await isFocused(importButton(page));
      await page.keyboard.press("Shift+Tab");
      await isFocused(newButton(page));
    });
  }
}

test("um produto novo digitado e fechado volta ao reabrir a partir de Categorias, vindo de Arquivados", async ({
  page,
}) => {
  await openScreen(page, "/products");
  const form = dialog(page, "Novo produto");
  await newButton(page).click();
  await form.getByLabel("Nome do produto").fill("Boné sem salvar");
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await statusTab(page, "Arquivados").click();
  await expect(newButton(page)).toHaveCount(0);
  await tab(page, "Categorias").click();
  await expect(contentOf(page, "Categorias")).toBeVisible();
  await newButton(page).click();
  await expect(form.getByLabel("Nome do produto")).toHaveValue(
    "Boné sem salvar"
  );
  await page.keyboard.press("Escape");
  await expect(newButton(page)).toBeFocused();
  await expect(statusTab(page, "Ativos")).toHaveAttribute(
    "aria-selected",
    "true"
  );
});

test("sem conexão, nas duas abas: Importar planilha desligado com o motivo e sem trocar de aba; Novo produto entra na fila a partir de Categorias", async ({
  context,
  page,
}) => {
  await page.setViewportSize(PHONES[0]);
  await serve(page);
  await page.goto("/products");
  await expect(page.locator(".sync-status")).toContainText(
    "Tudo sincronizado",
    { timeout: 20_000 }
  );
  await expect(contentOf(page, "Produtos")).toBeVisible();
  // the files of both tabs are here before the connection goes, as the installed app has them
  await tab(page, "Categorias").click();
  await expect(contentOf(page, "Categorias")).toBeVisible();
  await context.setOffline(true);
  for (const name of ["Produtos", "Categorias"] as const) {
    // biome-ignore lint/performance/noAwaitInLoops: one tab at a time
    await tab(page, name).click();
    await expect(contentOf(page, name)).toBeVisible();
    await expect(importButton(page)).toHaveAttribute("aria-disabled", "true");
    await expect(importButton(page)).toHaveAccessibleDescription(IMPORT_REASON);
    await expect(page.getByText(IMPORT_REASON)).toBeVisible();
    await importButton(page).click({ force: true });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
  }
  await expectNoSidewaysScroll(page);

  await newButton(page).click();
  const form = dialog(page, "Novo produto");
  await form.getByLabel("Nome do produto").fill("Cinto de couro");
  await form.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(form).toHaveCount(0);
  await expect(tab(page, "Produtos")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Aguardando envio")).toBeVisible();
});

test.describe("a 320 px com letra de 20 px", () => {
  skipOutsideChromium();
  for (const name of TABS) {
    reflowTest(
      `${name}: título, Novo produto, Importar planilha e abas, nesta ordem, sem rolagem lateral`,
      async ({ page, pointer }) => {
        await openReflowViewport(page, { pointer });
        await openScreen(page, PATHS[name]);
        await expectReflowFont(page);
        await expect(contentOf(page, name)).toBeVisible();
        await expectOnlyOnceAboveTheTabs(page);
        await expectStackedOnThePhone(page);
        await assertNothingClipped(
          page.locator("[data-title-line]", { has: newButton(page) })
        );
        await assertNoPageScroll(page);
      }
    );
  }
});
