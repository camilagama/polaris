/// <reference lib="dom" />
import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import {
  productionPolicy,
  serveUnderProductionCsp,
  watchCspViolations,
} from "./csp-fixture";
import { emptyIconFaults } from "../e2e-pwa/ui-guardrails/measures";
import { FORM_VIEWPORTS } from "./date-pickers";
import { activateByKeyboard, expectFocusRing } from "./focus-ring";
import { solidPng } from "./media-fixtures";
import { outboxCommands } from "./outbox-commands";
import { expectSamePlaces, placesOf } from "./same-place";
import { expectScreenTabsKeyboard, expectTabsKeyboard } from "./tabs-keyboard";
import { serveHealth, serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The products screen on the components of src/ui (v5.1, third migrated screen):
 * - in the lab of the offline screens (the device's collections, a seeded catalog): every control opens and changes
 *   state under the production Content-Security-Policy with zero violations, in the light and in the dark theme,
 *   and at 320 px nothing goes past the window;
 * - in the real route, with the API answered by the test (the server mode, no offline runtime): the list failing and
 *   being read again, the search, the name that is required, a product created and archived with the result said
 *   and focused (that no stray CSS reaches the screen is proven by e2e-pwa/ui-shell-isolation.e2e.ts).
 */
const DARK = /\bdark\b/;
const NOT_DARK = /^(?!.*\bdark\b).*$/;
const PRODUCT_OPEN_FAILED =
  /^Não foi possível abrir o produto\.\s*Tentar novamente$/;
const THEMES = [
  { dark: false, name: "claro", stored: "claro" },
  { dark: true, name: "escuro", stored: "escuro" },
] as const;

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});
/** What a write the platform cut says (`platformCut` below): it may have been saved. */
const SERVER_CUT_WRITE =
  "O Polaris está ocupado e não confirmou. Pode ter sido salvo: confira em alguns minutos antes de repetir.";
const unavailable = rpc(
  {
    code: "SERVICE_UNAVAILABLE",
    data: undefined,
    defined: false,
    message: "Unavailable",
    status: 503,
  },
  503
);

/** The Worker's own 503 for an unexpected fault, with its reason: on a write it may have come after the COMMIT. */
const serverBusy = rpc(
  {
    code: "SERVICE_UNAVAILABLE",
    data: { reason: "server_busy" },
    defined: false,
    message: "Unavailable",
    status: 503,
  },
  503
);
/** What a direct write that met `serverBusy` says: it may have been saved, so no second try is offered. */
const CHANGE_FAULT_UNKNOWN =
  "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir.";

/** The page Cloudflare answers for a Worker the platform killed (1102): a 503 with `cf-ray` and no mark. */
const platformCut = {
  body: "<html><body>Worker exceeded resource limits</body></html>",
  contentType: "text/html",
  headers: { "cf-ray": "8d1e2f3a4b5c6d7e-GRU" },
  status: 503,
};

/** The body without its scripts: what the person reads and what the markup carries, not the bundle. */
const bodyMarkup = (page: Page) =>
  page.evaluate(() => {
    const copy = document.body.cloneNode(true) as HTMLElement;
    for (const script of copy.querySelectorAll("script")) {
      script.remove();
    }
    return copy.innerHTML;
  });

const product = (n: number, name: string, status = "active") => ({
  archivedAt: null,
  categoryId: null,
  createdAt: STAMP,
  deletedAt: null,
  description: null,
  id: id(20 + n),
  name,
  organizationId: ORGANIZATION.id,
  status,
  updatedAt: STAMP,
  version: 1,
});

const CONFIGURATION = {
  configured: false,
  optionValues: [],
  productId: id(21),
  productVersion: 1,
  variants: [
    {
      id: id(31),
      isDefault: true,
      listPrice: null,
      sku: null,
      values: [],
      version: 1,
    },
  ],
};

// ---- the lab: the device's collections, a seeded catalog ----------------------------------------------------

async function openProductsLab(page: Page, stored = "claro", search = "") {
  await page.addInitScript((theme) => {
    window.localStorage.setItem("polaris-tema", theme);
  }, stored);
  await page.route("**/rpc/product/getVariants", (route) =>
    route.fulfill(rpc(CONFIGURATION))
  );
  await serveLabWorker(page);
  await page.goto(
    `/offline-screens-lab?screen=products&catalog=seeded${search}`
  );
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(screenOrDialog(page)).toBeVisible();
  await expect(page.getByText("Calça jeans")).toBeVisible();
}

/**
 * The screen is there: its title or, when an address opened a product, the dialog (a modal dialog takes the rest of
 * the page out of the accessibility tree, the title with it).
 */
const screenOrDialog = (page: Page) =>
  page
    .getByRole("heading", { exact: true, level: 1, name: "Produtos" })
    .or(page.getByRole("dialog"));

/** The list's tab of a status, read from the markup: under an open dialog it is out of the accessibility tree. */
const statusTab = (page: Page, name: string) =>
  page.locator('[role="tab"]', { hasText: name });

const menuOf = (page: Page, name: string) =>
  page.getByRole("button", { name: `Mais ações para ${name}` });
/** The row of a product, which opens it on Dados ("Editar" is not in the menu: the row is). */
const rowOf = (page: Page, name: string) =>
  page.getByRole("button", { exact: true, name: `Editar ${name}` });

/** Runs the clock and then sends one call of its own: it reaches the route after any resend the run let go. */
async function runClockFor(page: Page, milliseconds: number) {
  await page.clock.runFor(milliseconds);
  await page.evaluate(() => fetch("/rpc/settle").catch(() => undefined));
}

test("as abas Ativos e Arquivados: setas trocam de aba, Tab sai do grupo e o leitor de tela lê aba selecionada", async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name.includes("mobile"),
    "o teclado é o do desktop"
  );
  await openProductsLab(page);
  await expectTabsKeyboard(page, "Estado dos produtos", [
    "Ativos",
    "Arquivados",
  ]);
});

async function useEveryControl(page: Page) {
  // the menu of a row has no "Editar" (the row opens the product), and the form of an edit with its category
  await menuOf(page, "Camiseta do teste").click();
  await expect(page.getByRole("menuitem", { name: "Imagens" })).toBeVisible();
  await expect(
    page.getByRole("menuitem", { exact: true, name: "Editar" })
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await rowOf(page, "Camiseta do teste").click();
  const name = page.getByLabel("Nome do produto");
  await expect(name).toHaveValue("Camiseta do teste");
  await expect(name).toBeFocused();
  await expect(page.getByRole("dialog")).toContainText(
    "Produto · atualizado em 14/10/2026"
  );
  const category = page.getByRole("combobox", {
    exact: true,
    name: "Categoria",
  });
  await expect(category).toContainText("Roupas");
  await category.click();
  await page.getByRole("option", { exact: true, name: "Acessórios" }).click();
  await expect(category).toContainText("Acessórios");
  await page.getByLabel("Descrição").fill("Algodão, corte reto, azul.");
  await page.getByRole("button", { name: "Cancelar" }).click();
  // closing the form gives the focus back to the row of the product that was edited
  await expect(rowOf(page, "Camiseta do teste")).toBeFocused();

  // the variants: the options, the values and a combination
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  // the dialog of the product opens on its tab "Variantes", which takes the focus (the arrows go to the others)
  await expect(
    page.getByRole("dialog", { name: "Camiseta do teste" })
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Variantes" })).toBeFocused();
  await page.getByRole("checkbox", { name: "Cor" }).click();
  await page.getByLabel("Valores de Cor").fill("Azul\nPreta");
  await page.getByRole("button", { name: "Adicionar combinação" }).click();
  const color = page.getByRole("combobox", { exact: true, name: "Cor" });
  await color.click();
  await page.getByRole("option", { exact: true, name: "Azul" }).click();
  await expect(color).toContainText("Azul");
  await page.getByRole("button", { name: "Remover combinação 1" }).click();
  await page.getByRole("button", { name: "Fechar" }).last().click();
  await expect(menuOf(page, "Camiseta do teste")).toBeFocused();

  // the search and the archived list
  await page.getByLabel("Buscar produto").fill("CALCA");
  await expect(page.getByText("Calça jeans")).toBeVisible();
  await expect(page.getByText("Boné aba reta")).toHaveCount(0);
  await page.getByLabel("Buscar produto").fill("");
  await page.getByRole("tab", { name: "Arquivados" }).click();
  await expect(page.getByText("Jaqueta de inverno")).toBeVisible();
  await expect(page.getByRole("button", { name: "Novo produto" })).toHaveCount(
    0
  );
}

/**
 * The two projects of the config differ by the pointer and the viewport only, and the CI job that runs them has a
 * limit of 30 minutes: what is about the policy of the page or sets its own width runs once, on the desktop one.
 */
const onlyDesktop = (projectName: string) =>
  test.skip(
    projectName.includes("mobile"),
    "same page, set by the test itself"
  );

for (const theme of THEMES) {
  test(`tema ${theme.name}: Produtos abre e cada controle muda de estado sob a CSP de produção sem nenhuma violação`, async ({
    page,
  }, testInfo) => {
    onlyDesktop(testInfo.project.name);
    // the policy really is the strict one: no inline style may slip through
    expect(productionPolicy).toContain("style-src 'self'");
    expect(productionPolicy).not.toContain("unsafe-inline");
    await serveUnderProductionCsp(page);
    const csp = await watchCspViolations(page);
    await openProductsLab(page, theme.stored);
    await expect(page.locator("html")).toHaveClass(
      theme.dark ? DARK : NOT_DARK
    );
    await useEveryControl(page);
    expect(csp.violations()).toEqual([]);
  });
}

/** No box of the screen ends beyond the right edge of the window (the page may hide it, so boxes are measured). */
async function expectNoSidewaysScroll(page: Page) {
  const found = await page.evaluate(() => {
    // the screen and, when open, the product dialog (a portal outside the screen)
    const roots = document.querySelectorAll(
      '.products-page, [data-slot="dialog-content"]'
    );
    const limit = window.innerWidth + 0.5;
    const elements = [...roots].flatMap((root) => [
      ...root.querySelectorAll("*"),
    ]);
    const boxes = elements.map((element) => ({
      right: element.getBoundingClientRect().right,
      text: (element.textContent ?? "").trim().slice(0, 40),
    }));
    return {
      measured: boxes.length,
      past: boxes.filter((box) => box.right > limit),
    };
  });
  // nothing passes vacuously: the screen is there and was measured
  expect(found.measured).toBeGreaterThan(30);
  expect(found.past).toEqual([]);
}

test("a 320 px nada transborda: a lista, o formulário com erro, as variantes, as imagens e a pendência sem conexão", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await page.setViewportSize({ height: 740, width: 320 });
  await openProductsLab(page);
  await expectNoSidewaysScroll(page);

  await page.getByRole("button", { name: "Novo produto" }).first().click();
  await page.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(page.getByText("Informe o nome do produto.")).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Cancelar" }).click();

  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  await page.getByRole("checkbox", { name: "Cor" }).click();
  await page.getByLabel("Valores de Cor").fill("Azul\nPreta");
  await page.getByRole("button", { name: "Adicionar combinação" }).click();
  await expectNoSidewaysScroll(page);
  await page.getByRole("tab", { name: "Imagens" }).click();
  await expect(
    page.getByRole("heading", { level: 3, name: "Imagens associadas" })
  ).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.getByRole("button", { name: "Fechar" }).last().click();

  await page.getByLabel("Rede disponível").uncheck();
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  await page
    .getByLabel("Nome do produto")
    .fill(
      "Cinto de couro legítimo com fivela dourada, tamanho único ajustável"
    );
  await page.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(page.getByText("Aguardando envio")).toBeVisible();
  await expectNoSidewaysScroll(page);
});

// ---- the addresses in the lab: the product is looked up in the copy on the device ----------------------------

test("?produto=<uuid> no aparelho: abre o produto ativo e o arquivado na aba Variantes", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await openProductsLab(page, "claro", `&produto=${id(21)}`);
  await expect(
    page.getByRole("dialog", { name: "Camiseta do teste" })
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Variantes" })).toBeFocused();

  // an archived one: the list's tab changes and the dialog of that product opens
  await page.goto(
    `/offline-screens-lab?screen=products&catalog=seeded&produto=${id(26)}`
  );
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(
    page.getByRole("dialog", { name: "Jaqueta de inverno" })
  ).toBeVisible();
  await expect(statusTab(page, "Arquivados")).toHaveAttribute(
    "aria-selected",
    "true"
  );
});

test("?produto=<uuid>&variante=<uuid>: o campo de SKU da variante recebe o foco, e o rodapé leva ao estoque desse produto", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await openProductsLab(page, "claro", `&produto=${id(21)}&variante=${id(31)}`);
  await expect(
    page.getByRole("dialog", { name: "Camiseta do teste" })
  ).toBeVisible();
  await expect(page.locator(`#product-variant-sku-${id(31)}`)).toBeFocused();
  await expect(
    page.getByRole("link", { exact: true, name: "Ver estoque" })
  ).toHaveAttribute("href", "/inventory?busca=Camiseta+do+teste");

  // a variant that is not the product's: the tab keeps the focus, nothing else moves
  await page.goto(
    `/offline-screens-lab?screen=products&catalog=seeded&produto=${id(21)}&variante=${id(98)}`
  );
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(page.getByRole("tab", { name: "Variantes" })).toBeFocused();
  await expect(
    page.locator(`#product-variant-sku-${id(31)}`)
  ).not.toBeFocused();
});

const FOOTER_VIEWPORTS = [
  { height: 800, name: "760", width: 760 },
  { height: 800, name: "1280", width: 1280 },
] as const;
/** The rounding of two boxes laid on the same line. */
const FOOTER_CENTRE_TOLERANCE = 1;

for (const theme of THEMES) {
  for (const viewport of FOOTER_VIEWPORTS) {
    test(`rodapé do diálogo de produto, tema ${theme.name} a ${viewport.name} px: "Ver estoque" e os botões têm o mesmo centro vertical (até 1 px)`, async ({
      page,
    }, testInfo) => {
      onlyDesktop(testInfo.project.name);
      await page.setViewportSize(viewport);
      await openProductsLab(page, theme.stored, `&produto=${id(21)}`);
      const dialog = page.getByRole("dialog", { name: "Camiseta do teste" });
      await expect(dialog).toBeVisible();
      await expect(page.locator("html")).toHaveClass(
        theme.dark ? DARK : NOT_DARK
      );
      await dialog.getByRole("tab", { name: "Dados" }).click();
      const controls = [
        dialog.getByRole("link", { exact: true, name: "Ver estoque" }),
        dialog.getByRole("button", { exact: true, name: "Cancelar" }),
        dialog.getByRole("button", { exact: true, name: "Salvar alterações" }),
      ];
      await Promise.all(
        controls.map((control) => expect(control).toBeVisible())
      );
      const centres = async () =>
        Promise.all(
          controls.map(async (control) => {
            const box = await control.boundingBox();
            return box ? box.y + box.height / 2 : Number.NaN;
          })
        );
      await expect
        .poll(async () => {
          const [link = Number.NaN, ...buttons] = await centres();
          return buttons.length === 2
            ? Math.max(...buttons.map((centre) => Math.abs(link - centre)))
            : Number.NaN;
        })
        .toBeLessThanOrEqual(FOOTER_CENTRE_TOLERANCE);
    });
  }

  test(`rodapé do diálogo de produto, tema ${theme.name} a 360 px: "Ver estoque" e os botões ficam empilhados, sem rolagem lateral`, async ({
    page,
  }, testInfo) => {
    onlyDesktop(testInfo.project.name);
    await page.setViewportSize({ height: 740, width: 360 });
    await openProductsLab(page, theme.stored, `&produto=${id(21)}`);
    const dialog = page.getByRole("dialog", { name: "Camiseta do teste" });
    await expect(dialog).toBeVisible();
    await expect(page.locator("html")).toHaveClass(
      theme.dark ? DARK : NOT_DARK
    );
    await dialog.getByRole("tab", { name: "Dados" }).click();
    const boxes = await Promise.all(
      [
        dialog.getByRole("link", { exact: true, name: "Ver estoque" }),
        dialog.getByRole("button", { exact: true, name: "Cancelar" }),
        dialog.getByRole("button", { exact: true, name: "Salvar alterações" }),
      ].map(async (control) => {
        await expect(control).toBeVisible();
        return control.boundingBox();
      })
    );
    const stacked = boxes
      .map((box) => ({
        bottom: (box?.y ?? Number.NaN) + (box?.height ?? Number.NaN),
        top: box?.y ?? Number.NaN,
      }))
      .sort((a, b) => a.top - b.top);
    expect(stacked).toHaveLength(3);
    for (const [index, box] of stacked.slice(1).entries()) {
      expect(box.top).toBeGreaterThanOrEqual(
        (stacked[index]?.bottom ?? Number.POSITIVE_INFINITY) - 0.5
      );
    }
    await expectNoSidewaysScroll(page);
  });
}

test("?produto=<uuid> que não está na cópia do aparelho diz o mesmo texto e não abre o produto", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await openProductsLab(page, "claro", `&produto=${id(99)}`);
  await expect(page.getByRole("alert")).toHaveText(
    "Produto não encontrado. Escolha um produto na lista."
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await bodyMarkup(page)).not.toContain(id(99));
});

test("?novo=1 no aparelho abre o produto novo num passo só, sem abas, com o cursor no nome", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await openProductsLab(page, "claro", "&novo=1");
  const dialog = page.getByRole("dialog", { name: "Novo produto" });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("Nome do produto")).toBeFocused();
  await expect(dialog.getByRole("tablist")).toHaveCount(0);
});

// ---- the real route, with the API answered here ---------------------------------------------------------------

interface ServerOptions {
  /** One answer per call of `product/list`, in order; the last one repeats. */
  lists: ReadonlyArray<(route: Route) => Promise<void>>;
  others?: Record<string, (route: Route) => Promise<void>>;
  /** The address to open, with its query: `/products?novo=1`. */
  path?: string;
}

async function openServerScreen(
  page: Page,
  { lists, others, path = "/products" }: ServerOptions
) {
  let calls = 0;
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
    }
    if (procedure === "category/list") {
      return route.fulfill(rpc({ categories: [] }));
    }
    if (procedure === "product/list") {
      const answer = lists[Math.min(calls, lists.length - 1)];
      calls += 1;
      return answer ? answer(route) : route.abort("internetdisconnected");
    }
    const handler = others?.[procedure];
    return handler ? handler(route) : route.abort("internetdisconnected");
  });
  await page.goto(path);
  await expect(screenOrDialog(page)).toBeVisible();
}

const answer = (products: unknown[]) => (route: Route) =>
  route.fulfill(rpc({ products }));

const LIST_STATUS = /"status":"(\w+)"/;

/** `product/list` answered by the status the screen asked for (the address lookup asks for "all"). */
const answerByStatus =
  (byStatus: Record<string, unknown[]>) => (route: Route) => {
    const body = route.request().postData() ?? "";
    const status = LIST_STATUS.exec(body)?.[1] ?? "active";
    return route.fulfill(rpc({ products: byStatus[status] ?? [] }));
  };

const OTHER_STORE_PRODUCT = id(99);

async function expectBlockTitleOnlyForScreenReaders(
  page: Page,
  { name, path }: { name: string; path: string }
) {
  await page.goto(path);
  const block = page.getByRole("heading", { exact: true, level: 2, name });
  await expect(block, `h2 ${name} fica na árvore`).toHaveCount(1);
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Produtos" })
  ).toBeVisible();
  await expect
    .poll(async () => (await block.boundingBox())?.width ?? 0)
    .toBeLessThanOrEqual(1);
  await expect(
    page.getByRole("tab", { exact: true, name }).first()
  ).toBeVisible();
}

test("Produtos e Categorias: o título do bloco igual à aba aberta não se vê duas vezes, e a árvore de títulos fica a mesma", async ({
  page,
}) => {
  await page.setViewportSize({ height: 740, width: 360 });
  await openServerScreen(page, {
    lists: [answerByStatus({ active: [product(1, "Produto 01")] })],
  });
  await expectBlockTitleOnlyForScreenReaders(page, {
    name: "Produtos",
    path: "/products",
  });
  await expectBlockTitleOnlyForScreenReaders(page, {
    name: "Categorias",
    path: "/products?aba=categorias",
  });
});

const CATEGORIES_VIEWPORTS = [
  { height: 800, name: "1280", width: 1280 },
  { height: 740, name: "360", width: 360 },
] as const;
/** The gap of the page grid of a screen (`gap-4`): the line of the state filter to the next block of Categorias. */
const CATEGORIES_BLOCK_GAP = 16;
/** From this width the filter and the (i) share one line; below it the (i) goes under the filter. */
const CATEGORIES_NARROW = 320;
/** `sr-only` leaves the heading 1 px wide and high: more than that is a title that is drawn. */
const SR_ONLY_SIDE = 1;
/** The (i) sits at the centre of the filter line, give or take the rounding of two boxes. */
const CENTRE_TOLERANCE = 1.5;

for (const viewport of CATEGORIES_VIEWPORTS) {
  test(`Categorias na aba de Produtos: o título fica só para o leitor de tela, o cabeçalho não ocupa lugar e o (i) fecha a linha do filtro de estado · ${viewport.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({
      height: viewport.height,
      width: viewport.width,
    });
    await openServerScreen(page, {
      lists: [answerByStatus({ active: [product(1, "Produto 01")] })],
      path: "/products?aba=categorias",
    });
    const title = page.getByRole("heading", {
      exact: true,
      level: 2,
      name: "Categorias",
    });
    await expect(title).toHaveCount(1);
    const filter = page.getByRole("tablist", {
      name: "Estado das categorias",
    });
    const tip = page.getByRole("button", {
      exact: true,
      name: "Sobre Categorias",
    });
    await expect(tip).toBeVisible();
    const shape = await title.evaluate((heading) => {
      const line = heading.closest("[data-title-line]") as HTMLElement;
      const header = line.parentElement as HTMLElement;
      const row = document.querySelector("[data-status-line]") as HTMLElement;
      const tipButton = row.querySelector(
        '[data-slot="help-tip"]'
      ) as HTMLElement;
      const strip = row.querySelector('[role="tablist"]') as HTMLElement;
      const next = row.nextElementSibling as HTMLElement;
      const rect = (element: Element) => element.getBoundingClientRect();
      return {
        gapToBlock: rect(next).top - rect(row).bottom,
        headerDisplay: getComputedStyle(header).display,
        headingHeight: rect(heading).height,
        headingWidth: rect(heading).width,
        lineDisplay: getComputedStyle(line).display,
        rowHeight: rect(row).height,
        stripBottom: rect(strip).bottom,
        stripRight: rect(strip).right,
        stripTop: rect(strip).top,
        tipBottom: rect(tipButton).bottom,
        tipLeft: rect(tipButton).left,
        tipRight: rect(tipButton).right,
        tipTop: rect(tipButton).top,
        headerHasTip: header.contains(tipButton),
        scrollWidth: document.documentElement.scrollWidth,
      };
    });
    expect(
      shape.headingWidth,
      "título só para o leitor de tela"
    ).toBeLessThanOrEqual(SR_ONLY_SIDE);
    expect(shape.headingHeight).toBeLessThanOrEqual(SR_ONLY_SIDE);
    expect(shape.lineDisplay, "a linha não ocupa lugar").toBe("contents");
    expect(shape.headerDisplay, "o cabeçalho não ocupa lugar").toBe("contents");
    expect(shape.headerHasTip, "o (i) não está no cabeçalho").toBe(false);
    expect(
      shape.tipLeft,
      "o (i) vem depois do filtro, na mesma linha"
    ).toBeGreaterThanOrEqual(shape.stripRight);
    expect(
      Math.abs(
        (shape.tipTop + shape.tipBottom) / 2 -
          (shape.stripTop + shape.stripBottom) / 2
      ),
      "o (i) está no centro vertical do filtro"
    ).toBeLessThanOrEqual(CENTRE_TOLERANCE);
    expect(shape.scrollWidth, "rolagem lateral").toBeLessThanOrEqual(
      viewport.width
    );
    await expect(filter).toBeVisible();
    expect(
      shape.gapToBlock,
      "da linha do filtro ao bloco seguinte"
    ).toBeCloseTo(CATEGORIES_BLOCK_GAP, 0);
  });
}

test("Categorias na aba de Produtos a 320 px: o (i) desce para a linha de baixo, junto a Nova categoria, sem rolagem lateral", async ({
  page,
}) => {
  await page.setViewportSize({ height: 640, width: CATEGORIES_NARROW });
  await openServerScreen(page, {
    lists: [answerByStatus({ active: [product(1, "Produto 01")] })],
    path: "/products?aba=categorias",
  });
  const filter = page.getByRole("tablist", { name: "Estado das categorias" });
  const tip = page.getByRole("button", {
    exact: true,
    name: "Sobre Categorias",
  });
  await expect(tip).toBeVisible();
  const filterBox = await filter.boundingBox();
  const tipBox = await tip.boundingBox();
  const newBox = await page
    .getByRole("button", { exact: true, name: "Nova categoria" })
    .boundingBox();
  expect(filterBox).not.toBeNull();
  expect(tipBox).not.toBeNull();
  expect(newBox).not.toBeNull();
  const filterBottom = (filterBox?.y ?? 0) + (filterBox?.height ?? 0);
  expect(
    (newBox?.y ?? 0) - filterBottom,
    "a linha do (i) e de Nova categoria fica a 12 px do filtro"
  ).toBeCloseTo(12, 0);
  expect(
    (tipBox?.y ?? 0) + (tipBox?.height ?? 0) / 2,
    "o (i) fica no centro da linha de Nova categoria"
  ).toBeCloseTo((newBox?.y ?? 0) + (newBox?.height ?? 0) / 2, 0);
  expect(tipBox?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
    "rolagem lateral"
  ).toBeLessThanOrEqual(CATEGORIES_NARROW);
});

const STATUS_FILTER_JUMP = 1;

test("Produtos a 1280 px: o filtro Estado dos produtos fica no mesmo lugar em Ativos e em Arquivados, com e sem o botão Novo produto", async ({
  page,
}) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await openServerScreen(page, {
    lists: [
      answerByStatus({
        active: [product(1, "Produto 01")],
        archived: [product(2, "Produto 02")],
      }),
    ],
  });
  const filter = page.locator('[aria-label="Estado dos produtos"]');
  const newProduct = page.getByRole("button", { name: "Novo produto" });
  await expect(newProduct).toBeVisible();
  await expect(page.getByText("Produto 01").first()).toBeVisible();
  const activeTop = (await filter.boundingBox())?.y ?? Number.NaN;
  await statusTab(page, "Arquivados").click();
  await expect(statusTab(page, "Arquivados")).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(newProduct).toHaveCount(0);
  const archivedTop = (await filter.boundingBox())?.y ?? Number.NaN;
  expect(
    Math.abs(archivedTop - activeTop),
    "o filtro não sobe quando o botão some"
  ).toBeLessThanOrEqual(STATUS_FILTER_JUMP);
  await statusTab(page, "Ativos").click();
  await expect(newProduct).toBeVisible();
  expect(
    Math.abs(((await filter.boundingBox())?.y ?? Number.NaN) - activeTop)
  ).toBeLessThanOrEqual(STATUS_FILTER_JUMP);
});

const TITLE_LINE_VIEWS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 360, height: 740 },
} as const;

for (const [name, view] of Object.entries(TITLE_LINE_VIEWS)) {
  test(`Produtos em Arquivados a ${view.width} px: a linha do título ${name === "phone" ? "fica só com o título" : "guarda a altura do botão"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: view.height, width: view.width });
    await openServerScreen(page, {
      lists: [
        answerByStatus({
          active: [product(1, "Produto 01")],
          archived: [product(2, "Produto 02")],
        }),
      ],
    });
    await expect(page.getByText("Produto 01").first()).toBeVisible();
    const line = page.locator("[data-title-line]").first();
    await expect(line).toHaveCSS("display", name === "phone" ? "grid" : "flex");
    const filter = page.locator('[aria-label="Estado dos produtos"]');
    // the line inside the tab keeps only the title for a screen reader: a box there would push the search down
    const lineInTab = page.getByRole("tabpanel").locator("[data-title-line]");
    await expect(lineInTab).toHaveCSS("display", "contents");
    const newProduct = page.getByRole("button", { name: "Novo produto" });
    const activeTop = (await filter.boundingBox())?.y ?? Number.NaN;
    const lineHeight = (await line.boundingBox())?.height ?? Number.NaN;
    expect(
      lineHeight,
      "a linha do título guarda os botões de Novo produto e Importar planilha"
    ).toBeGreaterThanOrEqual((await newProduct.boundingBox())?.height ?? 0);
    const actionsHeight =
      (await line.locator("[data-title-actions]").boundingBox())?.height ??
      Number.NaN;
    const lineGap = await line.evaluate((grid) =>
      Number.parseFloat(getComputedStyle(grid).rowGap)
    );
    if (name === "phone") {
      expect(lineGap, "o gap da linha vem do estilo").toBeGreaterThan(0);
    }
    await statusTab(page, "Arquivados").click();
    await expect(statusTab(page, "Arquivados")).toHaveAttribute(
      "aria-selected",
      "true"
    );
    await expect(page.getByText("Produto 02").first()).toBeVisible();
    await expect(lineInTab).toHaveCSS("display", "contents");
    const archivedTop = (await filter.boundingBox())?.y ?? Number.NaN;
    const expectedRise = name === "phone" ? actionsHeight + lineGap : 0;
    expect(
      Math.abs(activeTop - archivedTop - expectedRise),
      name === "phone"
        ? "no toque o filtro sobe só o botão e o espaço dele, sem o item vazio da linha"
        : "a partir de 760 px o filtro não sobe"
    ).toBeLessThanOrEqual(STATUS_FILTER_JUMP);
    await expect(
      page.getByRole("heading", { exact: true, level: 2, name: "Produtos" })
    ).toHaveCount(1);
  });
}

// ---- the addresses: ?produto=<uuid> and ?novo=1 ----------------------------------------------------------------

const variantsOf = {
  "product/getVariants": (route: Route) => route.fulfill(rpc(CONFIGURATION)),
};

test("?produto=<uuid> abre o produto na aba Variantes, com o foco na aba", async ({
  page,
}) => {
  await page.setViewportSize({ height: 740, width: 360 });
  const many = Array.from({ length: 12 }, (_, index) =>
    product(index + 1, `Produto ${String(index + 1).padStart(2, "0")}`)
  );
  await openServerScreen(page, {
    lists: [answerByStatus({ active: many, all: many })],
    others: variantsOf,
    path: `/products?produto=${id(21)}`,
  });
  const dialog = page.getByRole("dialog", { name: "Produto 01" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("tab", { name: "Variantes" })).toBeFocused();
  await expect(
    dialog.getByRole("heading", { name: "Produto 01" })
  ).toBeInViewport();
  // closing it gives the focus back to the row, as when it is opened by the menu
  await dialog.getByRole("button", { name: "Fechar" }).last().click();
  await expect(menuOf(page, "Produto 01")).toBeFocused();
});

test("?produto=<uuid> com o servidor fora: um alerta só, e 'Tentar novamente' abre o produto com o foco na aba", async ({
  page,
}) => {
  const catalog = [product(1, "Camiseta do teste")];
  const server = { up: false as boolean };
  await openServerScreen(page, {
    lists: [
      (route) =>
        server.up
          ? answerByStatus({ active: catalog, all: catalog })(route)
          : route.fulfill(unavailable),
    ],
    others: variantsOf,
    path: `/products?produto=${id(21)}`,
  });
  const alert = page.getByRole("alert");
  // three tries (~1.5 s and ~4 s between them) before the screen says it failed
  await expect(alert).toHaveCount(1, { timeout: 15_000 });
  await expect(alert).toContainText(
    "O catálogo está temporariamente indisponível."
  );
  await expect(page.getByText("Não foi possível abrir o produto.")).toHaveCount(
    0
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  server.up = true;
  await alert.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(
    page.getByRole("dialog", { name: "Camiseta do teste" })
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Variantes" })).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("?produto=<uuid> que só a leitura do produto não consegue: o aviso tem o próprio 'Tentar novamente' e abre o produto", async ({
  page,
}) => {
  const catalog = [product(1, "Camiseta do teste")];
  let linkUp = false;
  await openServerScreen(page, {
    lists: [
      (route) => {
        const asksAll = (route.request().postData() ?? "").includes(
          '"status":"all"'
        );
        return asksAll && !linkUp
          ? route.fulfill(unavailable)
          : answerByStatus({ active: catalog, all: catalog })(route);
      },
    ],
    others: variantsOf,
    path: `/products?produto=${id(21)}`,
  });
  const alert = page.getByRole("alert");
  // three tries (~1.5 s and ~4 s between them) before the screen says it failed
  await expect(alert).toHaveCount(1, { timeout: 15_000 });
  await expect(alert).toHaveText(PRODUCT_OPEN_FAILED);
  await expect(page.getByText("Camiseta do teste")).toBeVisible();
  // the person is taken to the alert, which is where the button is
  await expect(page.locator(":focus").filter({ has: alert })).toHaveCount(1);
  linkUp = true;
  await alert.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(
    page.getByRole("dialog", { name: "Camiseta do teste" })
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Variantes" })).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("?produto=<uuid> de um produto arquivado abre a aba Arquivados e o produto, sem a aba Imagens", async ({
  page,
}) => {
  const archived = product(1, "Jaqueta de inverno", "archived");
  await openServerScreen(page, {
    lists: [
      answerByStatus({ active: [], all: [archived], archived: [archived] }),
    ],
    others: variantsOf,
    path: `/products?produto=${id(21)}`,
  });
  await expect(
    page.getByRole("dialog", { name: "Jaqueta de inverno" })
  ).toBeVisible();
  await expect(statusTab(page, "Arquivados")).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(page.getByRole("tab", { name: "Variantes" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Imagens" })).toHaveCount(0);
});

for (const [label, productId] of [
  ["que não existe", id(98)],
  ["de outra loja (a leitura da loja não o devolve)", OTHER_STORE_PRODUCT],
  ["removido", id(21)],
] as const) {
  test(`?produto=<uuid> ${label} diz o mesmo "Produto não encontrado" e não escreve o endereço`, async ({
    page,
  }) => {
    const removed = product(1, "Calça removida", "deleted");
    await openServerScreen(page, {
      lists: [
        answerByStatus({
          active: [product(2, "Calça jeans")],
          all: label === "removido" ? [removed] : [product(2, "Calça jeans")],
        }),
      ],
      others: variantsOf,
      path: `/products?produto=${productId}`,
    });
    const alert = page.getByRole("alert");
    await expect(alert).toHaveText(
      "Produto não encontrado. Escolha um produto na lista."
    );
    // the alert takes the focus (as the result of any action), and no product opens
    await expect(page.locator(":focus").filter({ has: alert })).toHaveCount(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Calça jeans")).toBeVisible();
    expect(await bodyMarkup(page)).not.toContain(productId);
    expect(await bodyMarkup(page)).not.toContain("Calça removida");
  });
}

for (const value of [
  "",
  "abc",
  "<script>alert(1)</script>",
  `${id(21)}x`,
  "00000000-0000-0000-0000-000000000000",
]) {
  test(`?produto=${value || "(vazio)"} não é um endereço de produto: a lista abre sem o produto, sem aviso e sem o valor`, async ({
    page,
  }) => {
    await openServerScreen(page, {
      lists: [answerByStatus({ active: [product(1, "Camiseta do teste")] })],
      others: variantsOf,
      path: `/products?produto=${encodeURIComponent(value)}`,
    });
    await expect(page.getByText("Camiseta do teste")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    if (value !== "") {
      expect(await bodyMarkup(page)).not.toContain(value);
    }
  });
}

test("?novo=1 abre o produto novo na tela inteira do celular, com o título à vista e o cursor no nome", async ({
  page,
}) => {
  await page.setViewportSize({ height: 740, width: 360 });
  await openServerScreen(page, {
    lists: [answer([])],
    path: "/products?novo=1",
  });
  const dialog = page.getByRole("dialog", { name: "Novo produto" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: "Novo produto" })
  ).toBeInViewport();
  await expect(page.getByLabel("Nome do produto")).toBeFocused();
});

test("depois de ?novo=1, abrir o formulário pelo botão volta a levar o foco ao nome", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    path: "/products?novo=1",
  });
  await expect(
    page.getByRole("dialog", { name: "Novo produto" })
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  await expect(page.getByLabel("Nome do produto")).toBeFocused();
});

for (const value of ["", "0", "true", "2", "<script>alert(1)</script>"]) {
  test(`?novo=${value || "(vazio)"} não abre o formulário e o valor não aparece na tela`, async ({
    page,
  }) => {
    await openServerScreen(page, {
      lists: [answer([product(1, "Camiseta do teste")])],
      path: `/products?novo=${encodeURIComponent(value)}`,
    });
    await expect(page.getByText("Camiseta do teste")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    if (value.startsWith("<")) {
      expect(await bodyMarkup(page)).not.toContain(value);
    }
  });
}

test("a lista que não carrega diz o motivo, oferece 'Tentar novamente' e some quando a leitura dá certo", async ({
  page,
}) => {
  await openServerScreen(page, {
    // the read tries twice more by itself (~1.5 s and ~4 s): only the third 503 reaches the screen
    lists: [
      (route) => route.fulfill(unavailable),
      (route) => route.fulfill(unavailable),
      (route) => route.fulfill(unavailable),
      answer([product(1, "Camiseta do teste")]),
    ],
  });
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(
    "O catálogo está temporariamente indisponível.",
    { timeout: 15_000 }
  );
  // an error is not an empty catalog
  await expect(page.getByText("Nenhum produto ainda")).toHaveCount(0);
  await alert.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByText("Camiseta do teste")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("sem produto, o vazio é só a frase, e o único Novo produto, o do título, abre o formulário com o cursor no nome e devolve o foco no Esc", async ({
  page,
}) => {
  await openServerScreen(page, { lists: [answer([])] });
  const empty = page.locator("[data-empty-state]");
  await expect(empty.getByText("Nenhum produto ainda")).toBeVisible();
  expect(await emptyIconFaults(page, 1)).toEqual([]);
  await expect(empty.getByRole("button")).toHaveCount(0);
  const newProduct = page.getByRole("button", { name: "Novo produto" });
  await expect(newProduct).toHaveCount(1);
  await newProduct.click();
  await expect(page.getByLabel("Nome do produto")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(newProduct).toBeFocused();
});

for (const viewport of FORM_VIEWPORTS) {
  test(`Produtos a ${viewport.name} px: o título, as abas, a busca, o filtro e o botão ficam no mesmo lugar (até 1 px) lendo, com produtos e vazio, e o botão é um só`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium-desktop",
      "a largura é a do teste"
    );
    await page.setViewportSize(viewport);
    // online all along: with no `/health` the reason under "Importar planilha" comes in the middle and moves the tabs
    await serveHealth(page);
    let rows = [product(1, "Produto 01")];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openServerScreen(page, {
      lists: [
        async (route) => {
          await gate;
          await answer(rows)(route);
        },
        (route) => answer(rows)(route),
      ],
    });
    const parts = {
      button: page.getByRole("button", { name: "Novo produto" }),
      filter: page.getByRole("tablist", { name: "Estado dos produtos" }),
      search: page.getByLabel("Buscar produto"),
      tabs: page.getByRole("tablist", { name: "Produtos e categorias" }),
      title: page.getByRole("heading", {
        exact: true,
        level: 1,
        name: "Produtos",
      }),
    };

    await expect(parts.button).toHaveCount(1);
    const reading = await placesOf(parts);

    release();
    await expect(page.getByText("Produto 01")).toBeVisible();
    await expect(parts.button).toHaveCount(1);
    expectSamePlaces("com produtos", reading, await placesOf(parts));

    rows = [];
    await page.reload();
    await expect(page.getByText("Nenhum produto ainda")).toBeVisible();
    await expect(parts.button).toHaveCount(1);
    expectSamePlaces("vazio", reading, await placesOf(parts));
  });
}

test("a busca ignora maiúsculas e acentos, diz quando nada casa e o número acompanha", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [
      answer([
        product(1, "Camiseta do teste"),
        product(2, "Calça jeans"),
        product(3, "Boné aba reta"),
      ]),
    ],
  });
  await expect(page.getByText("3 produtos")).toBeVisible();
  const search = page.getByLabel("Buscar produto");
  await search.fill("CALCA");
  await expect(page.getByText("Calça jeans")).toBeVisible();
  await expect(page.getByText("Camiseta do teste")).toHaveCount(0);
  await expect(page.getByText("1 de 3")).toBeVisible();
  await search.fill("tenis");
  await expect(page.getByText("Nenhum produto com “tenis”.")).toBeVisible();
  // "Limpar busca" shows only with text, empties the field and gives the focus back to it
  await page.getByRole("button", { name: "Limpar busca" }).click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(page.getByRole("button", { name: "Limpar busca" })).toHaveCount(
    0
  );
  await expect(page.getByText("3 produtos")).toBeVisible();
});

const ROW_NAMES = "[data-product-id] [data-row-open]";

test("lista longa: 50 de cada vez com 'Carregar mais', o total no alto com milhar, e a busca volta a uma página", async ({
  page,
}) => {
  const many = Array.from({ length: 1248 }, (_, index) =>
    product(index + 1, `Peça ${String(index + 1).padStart(4, "0")}`)
  );
  await openServerScreen(page, { lists: [answer(many)] });
  const count = page.getByText("1.248 produtos", { exact: true });
  await expect(count).toBeVisible();
  // the count sits beside the frame's title, above the rows, and is read before them
  const list = page.getByRole("list", {
    exact: true,
    name: "Produtos cadastrados",
  });
  const [countBox, listBox] = await Promise.all([
    count.boundingBox(),
    list.boundingBox(),
  ]);
  expect(countBox?.y ?? 0).toBeLessThan(listBox?.y ?? 0);
  await expect(page.locator(ROW_NAMES)).toHaveCount(50);
  await expect(menuOf(page, "Peça 0051")).toHaveCount(0);

  const more = page.getByRole("button", { name: "Carregar mais" });
  await more.click();
  await expect(page.locator(ROW_NAMES)).toHaveCount(100);
  // the keyboard goes on from the first new row
  await expect(rowOf(page, "Peça 0051")).toBeFocused();
  await expect(rowOf(page, "Peça 0100")).toBeVisible();
  await expect(count).toBeVisible();

  // a search starts again from one page, and so does clearing it
  const search = page.getByLabel("Buscar produto");
  await search.fill("peça 1");
  await expect(page.getByText("249 de 1.248 produtos")).toBeVisible();
  await expect(page.locator(ROW_NAMES)).toHaveCount(50);
  await search.fill("peça 11");
  await expect(page.getByText("100 de 1.248 produtos")).toBeVisible();
  await expect(page.locator(ROW_NAMES)).toHaveCount(50);
  await more.click();
  await expect(page.locator(ROW_NAMES)).toHaveCount(100);
  await expect(more).toHaveCount(0);
  // the button left with the last page: the focus is on the first new row, not on the body
  await expect(rowOf(page, "Peça 1150")).toBeFocused();
  await search.fill("");
  await expect(page.locator(ROW_NAMES)).toHaveCount(50);
});

test("a linha abre o produto: clique em qualquer ponto dela ou Enter no nome, e o foco volta à linha", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [
      answer([product(1, "Camiseta do teste"), product(2, "Calça jeans")]),
    ],
    others: variantsOf,
  });
  const row = page.locator(`[data-product-id="${id(22)}"]`);
  // the far side of the row, away from the name: the stretched button takes it
  const box = await row.boundingBox();
  const menuBox = await menuOf(page, "Calça jeans").boundingBox();
  if (!(box && menuBox)) {
    throw new Error("row not drawn");
  }
  await page.mouse.click(menuBox.x - 24, box.y + box.height / 2);
  const dialog = page.getByRole("dialog", { name: "Calça jeans" });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel("Nome do produto")).toBeFocused();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(rowOf(page, "Calça jeans")).toBeFocused();

  // the keyboard: Tab goes from the row to its menu, Enter on the row opens it
  await page.keyboard.press("Tab");
  await expect(menuOf(page, "Calça jeans")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rowOf(page, "Calça jeans")).toBeFocused();

  // the menu keeps its own place on the row: it opens the menu, not the product
  await menuOf(page, "Calça jeans").click();
  await expect(page.getByRole("menuitem", { name: "Variantes" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("o nome é obrigatório: o erro fica no campo, o foco volta a ele e nada é enviado", async ({
  page,
}) => {
  let created = 0;
  await openServerScreen(page, {
    lists: [answer([])],
    others: {
      "product/create": (route) => {
        created += 1;
        return route.abort("internetdisconnected");
      },
    },
  });
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  const name = page.getByLabel("Nome do produto");
  await name.fill("   ");
  await page.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(page.getByText("Informe o nome do produto.")).toBeVisible();
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  expect(created).toBe(0);
});

test("cadastrar: o formulário fecha, o resultado é dito e recebe o foco, e a lista é lida de novo", async ({
  page,
}) => {
  const created = product(1, "Bolsa de couro");
  await openServerScreen(page, {
    lists: [answer([]), answer([created])],
    others: {
      "product/create": (route) => route.fulfill(rpc(created)),
    },
  });
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  await page.getByLabel("Nome do produto").fill("Bolsa de couro");
  await activateByKeyboard(
    page,
    page.getByRole("button", { name: "Cadastrar produto" })
  );
  const notice = page.getByText("Produto “Bolsa de couro” cadastrado.");
  await expect(notice).toBeVisible();
  await expect(page.locator(":focus").filter({ has: notice })).toHaveCount(1);
  // the region of the notice has the ring of the keyboard
  await expectFocusRing(page.locator(":focus").filter({ has: notice }));
  await expect(page.getByLabel("Nome do produto")).toHaveCount(0);
  await expect(page.locator("[data-product-id]")).toContainText(
    "Bolsa de couro"
  );
});

test("cadastrar o 1º produto muda o pé do menu de 1 de 3 para 2 de 3 sem abrir o Início", async ({
  page,
}) => {
  const created = product(1, "Bolsa de couro");
  await page.setViewportSize({ height: 740, width: 360 });
  await page.addInitScript((organizationId) => {
    sessionStorage.setItem(
      "polaris.home.firstSteps",
      JSON.stringify({ done: 1, organizationId })
    );
  }, ORGANIZATION.id);
  await openServerScreen(page, {
    lists: [answer([]), answer([created])],
    others: {
      "product/create": (route) => route.fulfill(rpc(created)),
    },
  });
  const steps = (done: number) =>
    page.getByRole("dialog", { name: "Mais" }).getByRole("link", {
      exact: true,
      name: `Primeiros passos, ${done} de 3 concluídos`,
    });
  const more = page.getByRole("button", { exact: true, name: "Mais" });
  await more.click();
  await expect(steps(1)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Mais" })).toBeHidden();
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  await page.getByLabel("Nome do produto").fill("Bolsa de couro");
  await page.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(
    page.getByText("Produto “Bolsa de couro” cadastrado.")
  ).toBeVisible();
  await more.click();
  await expect(steps(2)).toBeVisible();
  await expect(steps(1)).toHaveCount(0);
});

test("o cadastro que o servidor recusa deixa o pé do menu em 1 de 3", async ({
  page,
}) => {
  await page.setViewportSize({ height: 740, width: 360 });
  await page.addInitScript((organizationId) => {
    sessionStorage.setItem(
      "polaris.home.firstSteps",
      JSON.stringify({ done: 1, organizationId })
    );
  }, ORGANIZATION.id);
  await openServerScreen(page, {
    lists: [answer([])],
    others: { "product/create": (route) => route.fulfill(unavailable) },
  });
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  await page.getByLabel("Nome do produto").fill("Bolsa de couro");
  await page.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await page.getByRole("button", { exact: true, name: "Mais" }).click();
  await expect(
    page.getByRole("dialog", { name: "Mais" }).getByRole("link", {
      exact: true,
      name: "Primeiros passos, 1 de 3 concluídos",
    })
  ).toBeVisible();
});

test("cadastrar com o 503 server_busy: diz que pode ter sido salvo, não repete sozinho e não oferece tentar novamente", async ({
  page,
}) => {
  await page.clock.install();
  let created = 0;
  await openServerScreen(page, {
    lists: [answer([])],
    others: {
      "product/create": (route) => {
        created += 1;
        return route.fulfill(serverBusy);
      },
    },
  });
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  await page.getByLabel("Nome do produto").fill("Bolsa de couro");
  await page.getByRole("button", { name: "Cadastrar produto" }).click();
  await expect(page.getByRole("alert")).toContainText(CHANGE_FAULT_UNKNOWN);
  await expect(page.getByRole("alert")).not.toContainText("Tente novamente");
  await expect(
    page.getByRole("button", { name: "Tentar novamente" })
  ).toHaveCount(0);
  // a write is never sent again by itself (the reads try twice more at ~1.5 s and ~4 s)
  await runClockFor(page, 6000);
  expect(created).toBe(1);
});

test("arquivar pelo menu: 'Arquivando…' na linha, o resultado dito e focado e a lista lida de novo", async ({
  page,
}) => {
  const shirt = product(1, "Camiseta do teste");
  let releaseArchive: () => void = () => undefined;
  const archiveCanAnswer = new Promise<void>((resolve) => {
    releaseArchive = resolve;
  });
  await openServerScreen(page, {
    lists: [answer([shirt]), answer([])],
    others: {
      "product/archive": async (route) => {
        await archiveCanAnswer;
        return route.fulfill(
          rpc({
            changed: true,
            product: { ...shirt, status: "archived", version: 2 },
          })
        );
      },
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Arquivar" }).click();
  await expect(page.locator("[data-product-id]")).toContainText("Arquivando…");
  await expect(menuOf(page, "Camiseta do teste")).toBeDisabled();
  releaseArchive();
  const notice = page.getByText("Produto “Camiseta do teste” arquivado.");
  await expect(notice).toBeVisible();
  await expect(page.locator(":focus").filter({ has: notice })).toHaveCount(1);
  await expect(page.getByText("Nenhum produto ainda")).toBeVisible();
});

test("desfazer o arquivamento restaura o produto pela mesma chamada do Restaurar e o aviso do restaurado não tem botão", async ({
  page,
}) => {
  const shirt = product(1, "Camiseta do teste");
  const archived = { ...shirt, status: "archived", version: 2 };
  let restored: unknown;
  await openServerScreen(page, {
    lists: [answer([shirt]), answer([]), answer([shirt])],
    others: {
      "product/archive": (route) =>
        route.fulfill(rpc({ changed: true, product: archived })),
      "product/restore": (route) => {
        restored = (route.request().postDataJSON() as { json: unknown }).json;
        return route.fulfill(
          rpc({
            changed: true,
            product: { ...shirt, status: "active", version: 3 },
          })
        );
      },
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Arquivar" }).click();
  await expect(
    page.getByText("Produto “Camiseta do teste” arquivado.")
  ).toBeVisible();
  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(
    page.getByText("Produto “Camiseta do teste” restaurado.")
  ).toBeVisible();
  expect(restored).toMatchObject({
    expectedVersion: 2,
    id: shirt.id,
    organizationId: ORGANIZATION.id,
  });
  await expect(page.getByRole("button", { name: "Desfazer" })).toHaveCount(0);
  await expect(page.locator("[data-product-id]")).toContainText(
    "Camiseta do teste"
  );
});

test("o desfazer que o servidor ocupado não confirmou diz que pode ter sido salvo e o botão continua", async ({
  page,
}) => {
  const shirt = product(1, "Camiseta do teste");
  let restores = 0;
  await openServerScreen(page, {
    lists: [answer([shirt]), answer([]), answer([]), answer([shirt])],
    others: {
      "product/archive": (route) =>
        route.fulfill(
          rpc({
            changed: true,
            product: { ...shirt, status: "archived", version: 2 },
          })
        ),
      "product/restore": (route) => {
        restores += 1;
        return restores === 1
          ? route.fulfill(serverBusy)
          : route.fulfill(
              rpc({
                changed: true,
                product: { ...shirt, status: "active", version: 3 },
              })
            );
      },
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Arquivar" }).click();
  await page.getByRole("button", { name: "Desfazer" }).click();
  // the Worker's own 503 is a fault it answered, not the platform's cut: the restore may have been saved
  await expect(page.getByRole("alert")).toContainText(CHANGE_FAULT_UNKNOWN);
  await expect(page.getByRole("alert")).not.toContainText("ocupado");
  const undo = page.getByRole("button", { name: "Desfazer" });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(
    page.getByText("Produto “Camiseta do teste” restaurado.")
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Desfazer" })).toHaveCount(0);
});

test("arquivar que o servidor recusa: o erro é dito e focado e a linha continua na lista", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: { "product/archive": (route) => route.fulfill(platformCut) },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Arquivar" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(SERVER_CUT_WRITE);
  await expect(page.locator(":focus").filter({ has: alert })).toHaveCount(1);
  await expect(page.locator("[data-product-id]")).toContainText(
    "Camiseta do teste"
  );
  // the menu is back for another try
  await expect(menuOf(page, "Camiseta do teste")).toBeEnabled();
});

test("editar: o formulário abre com os dados, salva pelo servidor com a versão lida e diz o resultado", async ({
  page,
}) => {
  const shirt = { ...product(1, "Camiseta do teste"), description: "Azul" };
  let sent: unknown;
  await openServerScreen(page, {
    lists: [answer([shirt])],
    others: {
      "product/update": (route) => {
        sent = (route.request().postDataJSON() as { json: unknown }).json;
        return route.fulfill(
          rpc({
            changed: true,
            product: { ...shirt, name: "Camiseta nova", version: 2 },
          })
        );
      },
    },
  });
  await rowOf(page, "Camiseta do teste").click();
  await expect(page.getByLabel("Descrição")).toHaveValue("Azul");
  await page.getByLabel("Nome do produto").fill("Camiseta nova");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(
    page.getByText("Produto “Camiseta nova” atualizado.")
  ).toBeVisible();
  expect(sent).toMatchObject({
    categoryId: null,
    description: "Azul",
    expectedVersion: 1,
    id: shirt.id,
    name: "Camiseta nova",
  });
  await expect(page.getByLabel("Nome do produto")).toHaveCount(0);
});

test("restaurar pelo menu de um produto arquivado diz o resultado", async ({
  page,
}) => {
  const jacket = product(1, "Jaqueta de inverno", "archived");
  await openServerScreen(page, {
    lists: [answer([]), answer([jacket]), answer([])],
    others: {
      "product/restore": (route) =>
        route.fulfill(
          rpc({ changed: true, product: { ...jacket, status: "active" } })
        ),
    },
  });
  await page.getByRole("tab", { name: "Arquivados" }).click();
  await menuOf(page, "Jaqueta de inverno").click();
  await page.getByRole("menuitem", { name: "Restaurar" }).click();
  await expect(
    page.getByText("Produto “Jaqueta de inverno” restaurado.")
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Desfazer" })).toHaveCount(0);
});

test("o menu de um produto arquivado tem Restaurar e não tem Imagens nem Arquivar", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [answer([product(1, "Jaqueta de inverno", "archived")])],
  });
  await page.getByRole("tab", { name: "Arquivados" }).click();
  await menuOf(page, "Jaqueta de inverno").click();
  await expect(page.getByRole("menuitem", { name: "Restaurar" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Variantes" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Imagens" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Arquivar" })).toHaveCount(0);
});

// ---- Excluir produto arquivado (corte excluir-produto-arquivado, item 2) --------------------------------------

const JACKET = "Jaqueta de inverno";
const DELETE_ITEM = /Excluir/;
const STOCK_ADDRESS = /^\/inventory\?busca=Jaqueta.*arquivados=1/;
const RATE_LIMITED_TEXT =
  /^Você excluiu muitos produtos agora\. Tente novamente às \d{2}:\d{2}\.$/;
const jacketArchived = () => product(1, JACKET, "archived");
const REREAD_MARK = "Atualizada em outro aparelho";
const refusalOf = (
  status: number,
  code: string,
  data: Record<string, unknown>
) => rpc({ code, data, defined: true, message: code, status }, status);

/** The server mode with one archived product, `product/delete` answered by `onDelete`, and the calls it got recorded. */
async function openArchivedJacket(
  page: Page,
  onDelete: (route: Route) => Promise<void>,
  extra: Record<string, (route: Route) => Promise<void>> = {}
) {
  const sent: unknown[] = [];
  await openServerScreen(page, {
    lists: [answerByStatus({ archived: [jacketArchived()] })],
    others: {
      "product/delete": (route) => {
        sent.push((route.request().postDataJSON() as { json: unknown }).json);
        return onDelete(route);
      },
      "product/getVariants": (route) =>
        route.fulfill(
          rpc({
            ...CONFIGURATION,
            variants: [
              CONFIGURATION.variants[0],
              { ...CONFIGURATION.variants[0], id: id(32), isDefault: false },
            ],
          })
        ),
      ...extra,
    },
  });
  await page.getByRole("tab", { name: "Arquivados" }).click();
  return sent;
}

const askToDelete = async (page: Page) => {
  await menuOf(page, JACKET).click();
  await page.getByRole("menuitem", { name: "Excluir…" }).click();
  return page.getByRole("dialog", { name: `Excluir produto “${JACKET}”?` });
};

test("Excluir… só existe no menu de produto arquivado, depois de Restaurar e separado dele (AC-2.1)", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [
      answerByStatus({
        active: [product(2, "Camiseta do teste")],
        archived: [jacketArchived()],
      }),
    ],
  });
  await menuOf(page, "Camiseta do teste").click();
  await expect(page.getByRole("menuitem", { name: "Arquivar" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: DELETE_ITEM })).toHaveCount(
    0
  );
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Arquivados" }).click();
  await menuOf(page, JACKET).click();
  const items = page
    .getByRole("menu")
    .locator('[role="menuitem"],[role="separator"]');
  await expect(items).toHaveText([
    "Variantes",
    "",
    "Restaurar",
    "",
    "Excluir…",
  ]);
  await expect(page.getByRole("menuitem", { name: "Arquivar" })).toHaveCount(0);
});

test("o diálogo de Excluir diz o que acontece, pede o nome e só habilita com o nome igual (AC-2.2, AC-2.3)", async ({
  page,
}) => {
  const sent = await openArchivedJacket(page, (route) =>
    route.fulfill(
      rpc({
        changed: true,
        product: { ...jacketArchived(), status: "deleted", version: 2 },
      })
    )
  );
  const dialog = await askToDelete(page);
  await expect(dialog).toContainText("Não dá para desfazer.");
  await expect(dialog).toContainText(
    "As vendas antigas continuam no histórico, com o nome que o item tinha."
  );
  await expect(dialog).toContainText(
    "Este produto libera 2 variantes do seu plano."
  );
  await expect(dialog).toContainText("O SKU não poderá ser usado de novo.");
  const field = dialog.getByLabel("Digite o nome do produto para confirmar");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await expect(
    dialog.getByText(`Escreva “${JACKET}” exatamente como aparece aqui.`)
  ).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "Excluir produto" });
  await expect(confirm).toHaveAttribute("aria-disabled", "true");
  // the reason is the label of the field, not a second sentence
  await expect(confirm).toHaveAccessibleDescription(
    "Digite o nome do produto para confirmar"
  );
  await field.fill("Jaqueta");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await field.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveText(
    "O nome digitado não é igual ao do produto."
  );
  expect(sent).toHaveLength(0);
  await field.fill("  jaqueta   DE  inverno ");
  await expect(confirm).not.toHaveAttribute("aria-disabled", "true");
  await field.press("Enter");
  await expect(page.getByText(`Produto “${JACKET}” excluído.`)).toBeVisible();
  expect(sent).toEqual([
    { expectedVersion: 1, id: id(21), organizationId: ORGANIZATION.id },
  ]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const how of [
  "Esc",
  "Manter arquivado",
  "Fechar",
  "clique fora",
] as const) {
  test(`${how} fecha o diálogo de Excluir sem excluir e devolve o foco ao menu do produto (AC-2.2, AC-2.10)`, async ({
    page,
  }) => {
    const sent = await openArchivedJacket(page, (route) =>
      route.abort("failed")
    );
    const dialog = await askToDelete(page);
    await dialog
      .getByLabel("Digite o nome do produto para confirmar")
      .fill(JACKET);
    if (how === "Esc") {
      await page.keyboard.press("Escape");
    } else if (how === "clique fora") {
      await page.mouse.click(2, 2);
    } else {
      await dialog.getByRole("button", { name: how }).click();
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(menuOf(page, JACKET)).toBeFocused();
    await expect(rowOf(page, JACKET)).toBeVisible();
    expect(sent).toHaveLength(0);
  });
}

test("saldo diferente de zero: a mensagem diz quanto há e leva ao Estoque, e o produto continua na lista (AC-2.4)", async ({
  page,
}) => {
  await openArchivedJacket(
    page,
    (route) =>
      route.fulfill(
        refusalOf(409, "CONFLICT", { reason: "product_stock_not_empty" })
      ),
    {
      "inventory/listBalances": (route) =>
        route.fulfill(
          rpc({
            entries: [{ quantity: 1 }, { quantity: 2 }],
            nextCursor: null,
          })
        ),
    }
  );
  const dialog = await askToDelete(page);
  await dialog
    .getByLabel("Digite o nome do produto para confirmar")
    .fill(JACKET);
  await dialog.getByRole("button", { name: "Excluir produto" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    `Não dá para excluir “${JACKET}” porque ele ainda tem 3 em estoque. Zere o estoque na baixa ou na contagem e tente novamente.`
  );
  const toStock = dialog.getByRole("link", { name: "Ver estoque" });
  await expect(toStock).toHaveAttribute("href", STOCK_ADDRESS);
  await expect(
    dialog.getByLabel("Digite o nome do produto para confirmar")
  ).toHaveValue(JACKET);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: JACKET })).toHaveCount(0);
  await expect(menuOf(page, JACKET)).toBeVisible();
  await expect(page.getByText("excluído.")).toHaveCount(0);
});

test("passou do teto por hora: a mensagem diz quando tentar novamente e o produto continua na lista (AC-2.8)", async ({
  page,
}) => {
  await openArchivedJacket(page, (route) =>
    route.fulfill(
      refusalOf(429, "TOO_MANY_REQUESTS", {
        limit: 50,
        reason: "product_delete_rate_limited",
        retryAfterSeconds: 1500,
      })
    )
  );
  const dialog = await askToDelete(page);
  await dialog
    .getByLabel("Digite o nome do produto para confirmar")
    .fill(JACKET);
  await dialog.getByRole("button", { name: "Excluir produto" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(RATE_LIMITED_TEXT);
  await expect(dialog.getByRole("alert")).not.toContainText("excluído.");
  await page.keyboard.press("Escape");
  await expect(menuOf(page, JACKET)).toBeVisible();
});

test("produto que mudou em outro aparelho: diz que mudou e relê a lista (AC-2.8)", async ({
  page,
}) => {
  await openArchivedJacket(page, (route) =>
    route.fulfill(
      refusalOf(409, "CONFLICT", { reason: "product_version_conflict" })
    )
  );
  const dialog = await askToDelete(page);
  await dialog
    .getByLabel("Digite o nome do produto para confirmar")
    .fill(JACKET);
  await dialog.getByRole("button", { name: "Excluir produto" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    `“${JACKET}” mudou em outro aparelho. Confira e tente novamente.`
  );
});

test("sem resposta do servidor: não diz que excluiu, diz que não confirmou (AC-2.7)", async ({
  page,
}) => {
  await openArchivedJacket(page, (route) =>
    route.abort("internetdisconnected")
  );
  const dialog = await askToDelete(page);
  await dialog
    .getByLabel("Digite o nome do produto para confirmar")
    .fill(JACKET);
  await dialog.getByRole("button", { name: "Excluir produto" }).click();
  await expect(dialog.getByRole("alert")).not.toContainText("excluído");
  await expect(dialog.getByRole("alert")).toContainText("não foi confirmada");
});

/** The list the screen reads, changed by the test while the dialog is open (what another device did). */
async function openArchivedJacketOnList(
  page: Page,
  catalog: { archived: unknown[] },
  onDelete: (route: Route, calls: number) => Promise<void>
) {
  const sent: { expectedVersion: number }[] = [];
  await openServerScreen(page, {
    lists: [(route) => answerByStatus({ archived: catalog.archived })(route)],
    others: {
      "product/delete": (route) => {
        sent.push(
          (
            route.request().postDataJSON() as {
              json: { expectedVersion: number };
            }
          ).json
        );
        return onDelete(route, sent.length);
      },
      "product/getVariants": (route) => route.fulfill(rpc(CONFIGURATION)),
    },
  });
  await page.getByRole("tab", { name: "Arquivados" }).click();
  return sent;
}

test("o produto sai da lista com o diálogo de Excluir aberto: a recusa relê a lista e o diálogo fecha (AC-2.9)", async ({
  page,
}) => {
  const catalog = { archived: [jacketArchived()] as unknown[] };
  const sent = await openArchivedJacketOnList(page, catalog, (route) => {
    catalog.archived = [];
    return route.fulfill(
      refusalOf(409, "CONFLICT", { reason: "product_lifecycle_conflict" })
    );
  });
  const dialog = await askToDelete(page);
  await dialog
    .getByLabel("Digite o nome do produto para confirmar")
    .fill(JACKET);
  await dialog.getByRole("button", { name: "Excluir produto" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Nenhum produto arquivado.")).toBeVisible();
  expect(sent).toHaveLength(1);
});

test("a lista relida traz a versão nova: a próxima tentativa de Excluir manda a versão nova (AC-2.8, AC-2.9)", async ({
  page,
}) => {
  const catalog = { archived: [jacketArchived()] as unknown[] };
  const sent = await openArchivedJacketOnList(page, catalog, (route, calls) => {
    if (calls === 1) {
      catalog.archived = [
        { ...jacketArchived(), description: REREAD_MARK, version: 2 },
      ];
      return route.fulfill(
        refusalOf(409, "CONFLICT", { reason: "product_version_conflict" })
      );
    }
    const { expectedVersion } = sent.at(-1) ?? { expectedVersion: 0 };
    if (expectedVersion !== 2) {
      return route.fulfill(
        refusalOf(409, "CONFLICT", { reason: "product_version_conflict" })
      );
    }
    return route.fulfill(
      rpc({
        changed: true,
        product: { ...jacketArchived(), status: "deleted", version: 3 },
      })
    );
  });
  const dialog = await askToDelete(page);
  await dialog
    .getByLabel("Digite o nome do produto para confirmar")
    .fill(JACKET);
  const confirm = dialog.getByRole("button", { name: "Excluir produto" });
  const reread = page.waitForResponse(async (response) => {
    if (new URL(response.url()).pathname !== "/rpc/product/list") {
      return false;
    }
    const body: unknown = await response.json().catch(() => null);
    const products = (body as { json?: { products?: unknown } } | null)?.json
      ?.products;
    return (
      Array.isArray(products) &&
      products.some(
        (listed: { name?: unknown; version?: unknown } | null) =>
          listed?.name === JACKET && listed.version === 2
      )
    );
  });
  await confirm.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "mudou em outro aparelho"
  );
  expect(sent.map((call) => call.expectedVersion)).toEqual([1]);
  await reread;
  // the hook retargets once the list shows the new version; nothing in the dialog changes, so the row's new description is the signal
  await expect(page.getByText(REREAD_MARK)).toBeVisible();
  await confirm.click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent.map((call) => call.expectedVersion)).toEqual([1, 2]);
  await expect(page.getByText(`Produto “${JACKET}” excluído.`)).toBeVisible();
});

test("sem conexão, com o aparelho preparado: Excluir… fica desligado, o diálogo aberto não envia e a fila não ganha comando (AC-2.7)", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  let sent = 0;
  await page.route("**/rpc/product/delete", (route) => {
    sent += 1;
    return route.abort("internetdisconnected");
  });
  await openProductsLab(page);
  await page.getByRole("tab", { name: "Arquivados" }).click();
  const queued = await outboxCommands(page);
  const dialog = await askToDelete(page);
  const field = dialog.getByLabel("Digite o nome do produto para confirmar");
  await field.fill(JACKET);
  const confirm = dialog.getByRole("button", { name: "Excluir produto" });
  await expect(confirm).not.toHaveAttribute("aria-disabled", "true");

  await setLabNetwork(page, false);
  await expect(
    dialog.getByText("Disponível quando houver conexão.")
  ).toBeVisible();
  await expect(confirm).toHaveAttribute("aria-disabled", "true");
  await expect(confirm).toHaveAccessibleDescription(
    "Disponível quando houver conexão."
  );
  await confirm.click({ force: true });
  await field.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(sent).toBe(0);
  expect(await outboxCommands(page)).toEqual(queued);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await menuOf(page, JACKET).click();
  await expect(
    page.getByRole("menuitem", { name: "Excluir…" })
  ).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  expect(sent).toBe(0);
  expect(await outboxCommands(page)).toEqual(queued);

  // the helper sees this device's outbox: a product kept offline is one more command
  await page.getByRole("tab", { name: "Ativos" }).click();
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  await page.getByLabel("Nome do produto").fill("Boné de lona");
  await page
    .getByRole("dialog", { name: "Novo produto" })
    .getByRole("button", { name: "Cadastrar produto" })
    .click();
  await expect(
    page.locator("[data-product-id]").filter({ hasText: "Boné de lona" })
  ).toContainText("Aguardando envio");
  expect(await outboxCommands(page)).toHaveLength(queued.length + 1);
});

test("com o aparelho preparado e a rede do servidor falhando: Excluir não diz que excluiu e a fila não ganha comando (AC-2.7)", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  let sent = 0;
  await page.route("**/rpc/product/delete", (route) => {
    sent += 1;
    return route.abort("internetdisconnected");
  });
  await openProductsLab(page);
  await page.getByRole("tab", { name: "Arquivados" }).click();
  const queued = await outboxCommands(page);
  const dialog = await askToDelete(page);
  await dialog
    .getByLabel("Digite o nome do produto para confirmar")
    .fill(JACKET);
  await dialog.getByRole("button", { name: "Excluir produto" }).click();
  await expect(dialog.getByRole("alert")).toContainText("não foi confirmada");
  expect(sent).toBe(1);
  expect(await outboxCommands(page)).toEqual(queued);
  await page.keyboard.press("Escape");
  await expect(menuOf(page, JACKET)).toBeVisible();
});

test("SKU repetido: o erro aparece no campo, diz qual SKU e não se confunde com o produto que mudou (U-14)", async ({
  page,
}) => {
  let skuAnswer: "duplicate" | "version" = "duplicate";
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: {
      "product/getVariants": (route) => route.fulfill(rpc(CONFIGURATION)),
      "product/setVariantSku": (route) =>
        route.fulfill(
          rpc(
            {
              code: "CONFLICT",
              data: {
                reason:
                  skuAnswer === "duplicate"
                    ? "duplicate_sku"
                    : "product_version_conflict",
              },
              defined: true,
              message: "Conflict",
              status: 409,
            },
            409
          )
        ),
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  const skuSection = page.getByRole("region", { name: "SKU das variantes" });
  const field = skuSection.getByRole("textbox");
  await field.fill("CAM-001");
  await skuSection.getByRole("button", { name: "Salvar SKU" }).click();

  // at the field, naming the SKU, tied to it; no alert at the end of the section and no "Atualizar variantes"
  const message =
    "O SKU CAM-001 já está em uso por outra variante. Use outro código.";
  await expect(skuSection.getByText(message)).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  const describedBy = await field.getAttribute("aria-describedby");
  await expect(page.locator(`[id="${describedBy}"]`)).toHaveText(message);
  await expect(field).toHaveValue("CAM-001");
  // the focus goes to the field of the variant that was refused (P-6), not to a block around it
  await expect(field).toBeFocused();
  await expect(
    skuSection.getByRole("button", { name: "Atualizar variantes" })
  ).toHaveCount(0);

  // typing another code takes the message away
  await field.fill("CAM-002");
  await expect(skuSection.getByText(message)).toHaveCount(0);
  await expect(field).not.toHaveAttribute("aria-invalid", "true");

  // a product that changed is another message, with its way out
  skuAnswer = "version";
  await skuSection.getByRole("button", { name: "Salvar SKU" }).click();
  await expect(skuSection.getByRole("alert")).toContainText(
    "O produto mudou. Atualize as variantes"
  );
  await expect(
    skuSection.getByRole("button", { name: "Atualizar variantes" })
  ).toBeVisible();
});

/** What the server answers an input its contract refuses (a tab of an older build sends a text over the limit). */
const inputRefused = rpc(
  {
    code: "BAD_REQUEST",
    data: { issues: [] },
    defined: false,
    message: "Input validation failed",
    status: 400,
  },
  400
);

test("SKU acima de 64: o campo diz a contagem e guarda o texto, 'Salvar SKU' fica desligado com o motivo e nada é enviado; a recusa do servidor não apaga o digitado", async ({
  page,
}) => {
  const sent: unknown[] = [];
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: {
      "product/getVariants": (route) => route.fulfill(rpc(CONFIGURATION)),
      "product/setVariantSku": (route) => {
        sent.push(route.request().postDataJSON());
        return route.fulfill(inputRefused);
      },
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  const skuSection = page.getByRole("region", { name: "SKU das variantes" });
  const field = skuSection.getByRole("textbox");
  const save = skuSection.getByRole("button", { name: "Salvar SKU" });
  const long = `SKU-${"A".repeat(67)}`;

  await field.fill(long);
  const message = "Use até 64 caracteres. Agora são 71.";
  await expect(skuSection.getByText(message)).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  const describedBy = await field.getAttribute("aria-describedby");
  await expect(page.locator(`[id="${describedBy}"]`)).toHaveText(message);
  await expect(page.locator(`[id="${describedBy}"]`)).toHaveAttribute(
    "role",
    "status"
  );
  // no native maxLength: the whole text stays in the field
  await expect(field).toHaveValue(long);
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await expect(save).toHaveAttribute("aria-describedby", describedBy ?? "");
  await field.press("Enter");
  await save.focus();
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue(long);
  expect(sent).toEqual([]);

  // within the limit the message goes; a server that still refuses the input keeps what was typed
  await field.fill("CAM-001");
  await expect(skuSection.getByText(message)).toHaveCount(0);
  await expect(save).not.toHaveAttribute("aria-disabled", "true");
  await save.click();
  await expect(skuSection.getByRole("alert")).toContainText(
    "Revise os valores e as combinações informadas."
  );
  await expect(field).toHaveValue("CAM-001");
  expect(sent).toHaveLength(1);
});

test("valor de opção acima de 80: o campo diz a contagem e guarda o texto, 'Salvar variantes' fica desligado com o motivo; a recusa do servidor não apaga o digitado", async ({
  page,
}) => {
  const sent: unknown[] = [];
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: {
      "product/configureVariants": (route) => {
        sent.push(route.request().postDataJSON());
        return route.fulfill(inputRefused);
      },
      "product/getVariants": (route) => route.fulfill(rpc(CONFIGURATION)),
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  await page.getByRole("checkbox", { name: "Cor" }).click();
  const values = page.getByLabel("Valores de Cor");
  const save = page.getByRole("button", { name: "Salvar variantes" });
  const long = `Azul\n${"a".repeat(91)}`;

  await values.fill(long);
  const message = "Use até 80 caracteres por valor. A linha 2 tem 91.";
  await expect(page.getByText(message)).toBeVisible();
  await expect(values).toHaveAttribute("aria-invalid", "true");
  const describedBy = (await values.getAttribute("aria-describedby")) ?? "";
  const errorId = describedBy
    .split(" ")
    .find((idRef) => idRef.endsWith("-error"));
  await expect(page.locator(`[id="${errorId}"]`)).toHaveText(message);
  await expect(page.locator(`[id="${errorId}"]`)).toHaveAttribute(
    "role",
    "status"
  );
  await expect(values).toHaveValue(long);
  await expect(save).toHaveAttribute("aria-disabled", "true");
  const warningId = await page
    .getByText(
      "Depois de salvar, não dá para incluir, trocar nem remover combinações. SKU e preço podem mudar."
    )
    .getAttribute("id");
  await expect(save).toHaveAttribute(
    "aria-describedby",
    `${errorId} ${warningId}`
  );
  await save.focus();
  await page.keyboard.press("Enter");
  expect(sent).toEqual([]);

  // within the limit, one combination, and a server that still refuses: the values and the combination stay
  await values.fill("Azul\nPreta");
  await expect(page.getByText(message)).toHaveCount(0);
  await page.getByRole("button", { name: "Adicionar combinação" }).click();
  await page.getByRole("combobox", { exact: true, name: "Cor" }).click();
  await page.getByRole("option", { exact: true, name: "Azul" }).click();
  await page.getByRole("listbox").waitFor({ state: "detached" });
  await save.click();
  await expect(
    page.getByText("Revise os valores e as combinações informadas.")
  ).toBeVisible();
  await expect(values).toHaveValue("Azul\nPreta");
  await expect(
    page.getByRole("combobox", { exact: true, name: "Cor" })
  ).toHaveText("Azul");
  expect(sent).toHaveLength(1);
});

test("variantes: o aviso do SKU só com opção marcada, linhas vazias não são repetidas, e os rótulos e o exemplo do preço cabem em 360 px", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await page.setViewportSize({ height: 740, width: 360 });
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: {
      "product/getVariants": (route) =>
        route.fulfill(
          rpc({
            ...CONFIGURATION,
            variants: [{ ...CONFIGURATION.variants[0], sku: "CAM-1" }],
          })
        ),
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();

  // P-11 and P-8: the label has a middle dot, and the example of the price is short
  const skuSection = page.getByRole("region", { name: "SKU das variantes" });
  await expect(
    skuSection.getByRole("textbox", { name: "SKU · Variante padrão" })
  ).toHaveValue("CAM-1");
  const priceSection = page.getByRole("region", {
    name: "Preço de tabela das variantes",
  });
  await expect(
    priceSection.getByRole("textbox", {
      name: "Preço de tabela · Variante padrão",
    })
  ).toHaveAttribute("placeholder", "Ex.: 49,90");

  // P-7: the default variant has a SKU, but nobody asked for options yet: no warning
  const warning = page.getByText("Limpe o SKU da variante padrão");
  await expect(warning).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Cor" }).click();
  await expect(warning).toBeVisible();

  // P-5: two rows that still have no color are not a repeated combination
  const repeated = page.getByText("Cada combinação precisa ser única.");
  await page.getByLabel("Valores de Cor").fill("Azul\nPreta");
  const addRow = page.getByRole("button", { name: "Adicionar combinação" });
  await addRow.click();
  await expect(
    page.getByRole("combobox", { exact: true, name: "Cor" }).nth(0)
  ).toBeFocused();
  await addRow.click();
  await expect(page.getByText("Combinação 2")).toBeVisible();
  await expect(
    page.getByRole("combobox", { exact: true, name: "Cor" }).nth(1)
  ).toBeFocused();
  // the add row is the last row of the list: under the last combination, the whole width of it
  const lastCombination = page
    .getByRole("listitem")
    .filter({ hasText: "Combinação 2" });
  const [rowBox, listBox] = await Promise.all([
    addRow.boundingBox(),
    lastCombination.boundingBox(),
  ]);
  expect(rowBox?.y ?? 0).toBeGreaterThanOrEqual(
    (listBox?.y ?? 0) + (listBox?.height ?? 0)
  );
  expect(rowBox?.width ?? 0).toBeGreaterThanOrEqual((listBox?.width ?? 0) - 1);
  await expect(repeated).toHaveCount(0);
  // the same color in both is
  const colors = page.getByRole("combobox", { exact: true, name: "Cor" });
  await colors.nth(0).click();
  await page.getByRole("option", { exact: true, name: "Azul" }).click();
  await page.getByRole("listbox").waitFor({ state: "detached" });
  await colors.nth(1).click();
  await page.getByRole("option", { exact: true, name: "Azul" }).click();
  await expect(repeated).toBeVisible();
});

test("variantes: 'Limpar SKU \"CAM-1\" da variante padrão' no aviso limpa o SKU, o aviso some e o foco vai ao campo vazio", async ({
  page,
}) => {
  const skus: unknown[] = [];
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: {
      "product/getVariants": (route) =>
        route.fulfill(
          rpc({
            ...CONFIGURATION,
            variants: [{ ...CONFIGURATION.variants[0], sku: "CAM-1" }],
          })
        ),
      "product/setVariantSku": (route) => {
        const { json } = route.request().postDataJSON() as {
          json: { sku: string; variantId: string };
        };
        skus.push(json);
        return route.fulfill(
          rpc({
            changed: true,
            configuration: { ...CONFIGURATION, productVersion: 2 },
            product: { ...product(1, "Camiseta do teste"), version: 2 },
          })
        );
      },
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  await page.getByRole("checkbox", { name: "Cor" }).click();
  const warning = page.getByText(
    "Limpe o SKU da variante padrão antes de configurar opções: a configuração a substitui."
  );
  await expect(warning).toBeVisible();
  await page
    .getByRole("button", { name: 'Limpar SKU "CAM-1" da variante padrão' })
    .click();
  await expect(warning).toHaveCount(0);
  // the action is said after it, naming the code that is gone
  await expect(
    page.getByText('SKU "CAM-1" apagado da variante padrão.')
  ).toBeVisible();
  const sku = page.getByRole("textbox", { name: "SKU · Variante padrão" });
  await expect(sku).toHaveValue("");
  await expect(sku).toBeFocused();
  expect(skus).toMatchObject([{ sku: "", variantId: id(31) }]);
  // the option picked before the clear is still there, and the save of the variants is no longer held by the SKU
  await expect(page.getByRole("checkbox", { name: "Cor" })).toBeChecked();
});

test("variantes: 'Salvar variantes' se alcança acima do rodapé, no fim da rolagem, a 320, 360 e 1280 px", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: variantsOf,
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  await page.getByRole("checkbox", { name: "Cor" }).click();
  await page.getByLabel("Valores de Cor").fill("Azul\nPreta");
  await page.getByRole("button", { name: "Adicionar combinação" }).click();
  await page.getByRole("combobox", { exact: true, name: "Cor" }).click();
  await page.getByRole("option", { exact: true, name: "Azul" }).click();
  await page.getByRole("listbox").waitFor({ state: "detached" });
  const save = page.getByRole("button", { name: "Salvar variantes" });
  await expect(save).toBeEnabled();
  const body = page.locator('[data-slot="dialog-body"]');
  const footer = page.locator('[data-slot="dialog-footer"]');
  const expectNotCovered = async () => {
    const box = await save.boundingBox();
    const footerBox = await footer.boundingBox();
    expect(box).not.toBeNull();
    expect(footerBox).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
      (footerBox?.y ?? 0) + 0.5
    );
    // what is at the centre of the button is the button: nothing is over it
    expect(
      await save.evaluate((element) => {
        const { height, width, x, y } = element.getBoundingClientRect();
        const top = document.elementFromPoint(x + width / 2, y + height / 2);
        return top !== null && element.contains(top);
      })
    ).toBe(true);
  };
  const scrollBodyTo = (top: number) =>
    body.evaluate((element, value) => {
      element.scrollTop = value;
    }, top);
  // at the end of the scroll the button is reached: above the fixed footer, with nothing over it
  const expectReachable = async () => {
    expect(
      await body.evaluate(
        (element) => element.scrollHeight - element.clientHeight
      )
    ).toBeGreaterThan(0);
    await scrollBodyTo(100_000);
    await expectNotCovered();
  };
  await page.setViewportSize({ height: 740, width: 360 });
  await expectReachable();
  await page.setViewportSize({ height: 740, width: 320 });
  await expectReachable();
  await page.setViewportSize({ height: 800, width: 1280 });
  await expectReachable();
});

test("variantes digitadas voltam depois do Esc e do Fechar; Cancelar as descarta", async ({
  page,
}) => {
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: variantsOf,
  });
  const openVariants = async () => {
    await menuOf(page, "Camiseta do teste").click();
    await page.getByRole("menuitem", { name: "Variantes" }).click();
    await expect(page.getByRole("checkbox", { name: "Cor" })).toBeVisible();
  };
  const color = page.getByRole("checkbox", { name: "Cor" });
  const values = page.getByLabel("Valores de Cor");
  await openVariants();
  await color.click();
  await values.fill("Azul\nPreta");
  await page.getByRole("button", { name: "Adicionar combinação" }).click();
  await expect(page.getByText("Combinação 1")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openVariants();
  await expect(color).toBeChecked();
  await expect(values).toHaveValue("Azul\nPreta");
  await expect(page.getByText("Combinação 1")).toBeVisible();

  await page.getByRole("button", { name: "Fechar" }).last().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openVariants();
  await expect(values).toHaveValue("Azul\nPreta");

  await page.getByRole("tab", { name: "Dados" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openVariants();
  await expect(color).not.toBeChecked();
  await expect(values).toHaveCount(0);
  await expect(page.getByText("Nenhuma combinação adicionada.")).toBeVisible();
});

test("o erro de 'Salvar SKU' e de 'Salvar preço' é um alerta com texto e ícone; o sucesso é status e o conflito oferece 'Atualizar variantes'", async ({
  page,
}) => {
  let skuAnswer: "conflict" | "ok" | "unavailable" = "unavailable";
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: {
      "product/getVariants": (route) => route.fulfill(rpc(CONFIGURATION)),
      "product/setVariantListPrice": (route) => route.fulfill(unavailable),
      "product/setVariantSku": (route) => {
        if (skuAnswer === "ok") {
          return route.fulfill(
            rpc({
              changed: true,
              configuration: {
                ...CONFIGURATION,
                variants: [{ ...CONFIGURATION.variants[0], sku: "CAM-1" }],
              },
              product: product(1, "Camiseta do teste"),
            })
          );
        }
        return route.fulfill(
          skuAnswer === "conflict"
            ? rpc(
                {
                  code: "CONFLICT",
                  data: undefined,
                  defined: false,
                  message: "Conflict",
                  status: 409,
                },
                409
              )
            : platformCut
        );
      },
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  const skuSection = page.getByRole("region", { name: "SKU das variantes" });
  await skuSection.getByRole("textbox").fill("CAM-1");
  await skuSection.getByRole("button", { name: "Salvar SKU" }).click();
  const skuAlert = skuSection.getByRole("alert");
  await expect(skuAlert).toContainText(SERVER_CUT_WRITE);
  await expect(skuAlert.locator("svg")).toHaveCount(1);
  await expect(skuSection.getByRole("status")).toHaveCount(0);

  const priceSection = page.getByRole("region", {
    name: "Preço de tabela das variantes",
  });
  await priceSection.getByRole("textbox").fill("59,90");
  await priceSection.getByRole("button", { name: "Salvar preço" }).click();
  await expect(priceSection.getByRole("alert")).toContainText(
    CHANGE_FAULT_UNKNOWN
  );
  await expect(priceSection.getByRole("alert")).not.toContainText("ocupado");
  await expect(priceSection.getByRole("alert").locator("svg")).toHaveCount(1);

  skuAnswer = "conflict";
  await skuSection.getByRole("button", { name: "Salvar SKU" }).click();
  await expect(
    skuSection.getByRole("button", { name: "Atualizar variantes" })
  ).toBeVisible();

  skuAnswer = "ok";
  await skuSection.getByRole("button", { name: "Salvar SKU" }).click();
  await expect(skuSection.getByRole("status")).toHaveText("SKU salvo.");
  await expect(skuSection.getByRole("alert")).toHaveCount(0);
});

// ---- the product in tabs, Dados · Variantes · Imagens, inside the form dialog (F3.3) ----------------------------

/** The lab's network, switched by its own control under the veil of the dialog (a click by the page, not a tap). */
const setLabNetwork = (page: Page, online: boolean) =>
  page.getByLabel("Rede disponível").evaluate((box, on) => {
    if ((box as HTMLInputElement).checked !== on) {
      (box as HTMLInputElement).click();
    }
  }, online);

test("as abas do produto: nome de cada aba e do painel, setas movem o foco, Enter abre e Home/End vão às pontas", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await openProductsLab(page);
  await rowOf(page, "Camiseta do teste").click();
  const dialog = page.getByRole("dialog", { name: "Camiseta do teste" });
  await expect(
    dialog.getByRole("tablist", { name: "Partes do produto" })
  ).toBeVisible();
  // each panel is named by its tab
  await expect(dialog.getByRole("tabpanel", { name: "Dados" })).toBeVisible();
  await expectScreenTabsKeyboard(page, "Partes do produto", [
    "Dados",
    "Variantes",
    "Imagens",
  ]);
  await dialog.getByRole("tab", { name: "Dados" }).click();
  await expect(dialog.getByRole("tabpanel", { name: "Dados" })).toBeVisible();
  await dialog.getByRole("tab", { name: "Dados" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByRole("tabpanel", { name: "Variantes" })
  ).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("tab", { name: "Imagens" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("tabpanel", { name: "Imagens" })).toBeVisible();
});

test("trocar de aba não perde o rascunho de nenhuma aba e não cria passo no histórico", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await openProductsLab(page);
  const steps = await page.evaluate(() => window.history.length);
  await rowOf(page, "Camiseta do teste").click();
  const dialog = page.getByRole("dialog", { name: "Camiseta do teste" });
  await page.getByLabel("Nome do produto").fill("Camiseta azul");
  await dialog.getByRole("tab", { name: "Variantes" }).click();
  await page.getByRole("checkbox", { name: "Cor" }).click();
  await page.getByLabel("Valores de Cor").fill("Azul\nPreta");
  await dialog.getByRole("tab", { name: "Imagens" }).click();
  // the picker is a button in Portuguese, and the name of the file is said beside it
  await expect(
    page.getByRole("button", { exact: true, name: "Escolher imagem" })
  ).toBeVisible();
  await expect(page.getByText("Nenhuma imagem escolhida")).toBeVisible();
  await page.getByLabel("Escolher imagem").setInputFiles({
    buffer: solidPng(900, 600),
    mimeType: "image/png",
    name: "foto.png",
  });
  await expect(page.getByText("foto.png", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Enviar imagem" })
  ).toBeEnabled();
  await dialog.getByRole("tab", { name: "Dados" }).click();
  await expect(page.getByLabel("Nome do produto")).toHaveValue("Camiseta azul");
  await dialog.getByRole("tab", { name: "Variantes" }).click();
  await expect(page.getByRole("checkbox", { name: "Cor" })).toBeChecked();
  await expect(page.getByLabel("Valores de Cor")).toHaveValue("Azul\nPreta");
  await dialog.getByRole("tab", { name: "Imagens" }).click();
  await expect(
    page.getByRole("button", { name: "Enviar imagem" })
  ).toBeEnabled();
  expect(await page.evaluate(() => window.history.length)).toBe(steps);
});

test("erro numa aba que não está à vista: salvar abre a aba Dados marcada, com o foco no campo, e nada é enviado", async ({
  page,
}) => {
  let updates = 0;
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: {
      ...variantsOf,
      "product/update": (route) => {
        updates += 1;
        return route.abort("internetdisconnected");
      },
    },
  });
  await rowOf(page, "Camiseta do teste").click();
  const dialog = page.getByRole("dialog", { name: "Camiseta do teste" });
  await page.getByLabel("Nome do produto").fill("");
  await dialog.getByRole("tab", { name: "Variantes" }).click();
  await expect(page.getByLabel("Nome do produto")).toBeHidden();
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  const data = dialog.getByRole("tab", {
    exact: true,
    name: "Dados (com erro)",
  });
  await expect(data).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Nome do produto")).toBeFocused();
  await expect(page.getByLabel("Nome do produto")).toHaveAttribute(
    "aria-invalid",
    "true"
  );
  await expect(dialog.getByText("Informe o nome do produto.")).toBeVisible();
  // the mark stays on the tab while the error is there, and goes with it
  await dialog.getByRole("tab", { name: "Variantes" }).click();
  await expect(data).toBeVisible();
  await dialog.getByRole("tab", { name: "Dados" }).click();
  await page.getByLabel("Nome do produto").fill("Camiseta");
  await expect(
    dialog.getByRole("tab", { name: "Dados (com erro)" })
  ).toHaveCount(0);
  expect(updates).toBe(0);
});

test("salvar os dados com variantes por salvar na outra aba não fecha o diálogo e diz o que falta", async ({
  page,
}) => {
  const shirt = product(1, "Camiseta do teste");
  await openServerScreen(page, {
    lists: [answer([shirt])],
    others: {
      ...variantsOf,
      "product/update": (route) =>
        route.fulfill(
          rpc({
            changed: true,
            product: { ...shirt, name: "Camiseta nova", version: 2 },
          })
        ),
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  await page.getByRole("checkbox", { name: "Cor" }).click();
  await page.getByRole("tab", { name: "Dados" }).click();
  await page.getByLabel("Nome do produto").fill("Camiseta nova");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  const notice = page.getByText(
    "Produto “Camiseta nova” atualizado. Falta tocar em Salvar variantes na aba Variantes."
  );
  await expect(notice).toBeVisible();
  await expect(page.locator(":focus").filter({ has: notice })).toHaveCount(1);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("tab", { name: "Variantes" }).click();
  await expect(page.getByRole("checkbox", { name: "Cor" })).toBeChecked();
});

test("preço e SKU digitados na aba Variantes e o botão do rodapé: o aviso diz qual botão salva, e os dois ficam acima do rodapé a 360 px", async ({
  page,
}) => {
  const shirt = product(1, "Camiseta do teste");
  const updates: unknown[] = [];
  await page.setViewportSize({ height: 740, width: 360 });
  await openServerScreen(page, {
    lists: [answer([shirt])],
    others: {
      ...variantsOf,
      "product/update": (route) => {
        updates.push(route.request().postDataJSON());
        return route.fulfill(rpc({ changed: false, product: shirt }));
      },
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  const priceSection = page.getByRole("region", {
    name: "Preço de tabela das variantes",
  });
  const skuSection = page.getByRole("region", { name: "SKU das variantes" });
  await priceSection.getByRole("textbox").fill("59,90");
  await skuSection.getByRole("textbox").fill("CAM-1");
  await page.getByRole("tab", { name: "Dados" }).click();
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  const notice = page.getByText(
    "Falta tocar em Salvar preço e Salvar SKU na aba Variantes."
  );
  await expect(notice).toBeVisible();
  await expect(page.getByText("Nada mudou.")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(updates).toHaveLength(1);

  await page.getByRole("tab", { name: "Variantes" }).click();
  const footer = page.locator('[data-slot="dialog-footer"]');
  const expectAboveFooter = async (button: Locator) => {
    await button.scrollIntoViewIfNeeded();
    const box = await button.boundingBox();
    const footerBox = await footer.boundingBox();
    expect(box).not.toBeNull();
    expect(footerBox).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
      (footerBox?.y ?? 0) + 0.5
    );
    expect(
      await button.evaluate((element) => {
        const { height, width, x, y } = element.getBoundingClientRect();
        const top = document.elementFromPoint(x + width / 2, y + height / 2);
        return top !== null && element.contains(top);
      })
    ).toBe(true);
  };
  await expectAboveFooter(
    priceSection.getByRole("button", { name: "Salvar preço" })
  );
  await expectAboveFooter(
    skuSection.getByRole("button", { name: "Salvar SKU" })
  );
});

test("no celular, o voltar fecha o produto e guarda o rascunho; Cancelar o descarta", async ({
  page,
}) => {
  await page.setViewportSize({ height: 740, width: 360 });
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: variantsOf,
  });
  const address = page.url();
  await rowOf(page, "Camiseta do teste").click();
  await page.getByLabel("Nome do produto").fill("Camiseta guardada");
  // the tabs change in place: the step back closes the dialog, it does not walk back through the tabs
  await page.getByRole("tab", { name: "Variantes" }).click();
  await page.getByRole("tab", { name: "Dados" }).click();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(page.url()).toBe(address);
  await expect(rowOf(page, "Camiseta do teste")).toBeFocused();

  await rowOf(page, "Camiseta do teste").click();
  await expect(page.getByLabel("Nome do produto")).toHaveValue(
    "Camiseta guardada"
  );
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await rowOf(page, "Camiseta do teste").click();
  await expect(page.getByLabel("Nome do produto")).toHaveValue(
    "Camiseta do teste"
  );
});

test("sem internet no produto aberto: a faixa com 'Tentar agora', Salvar desligado com o motivo e a imagem escolhida continua", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  let updates = 0;
  await page.route("**/rpc/product/update", (route) => {
    updates += 1;
    return route.abort("internetdisconnected");
  });
  await openProductsLab(page);
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Imagens" }).click();
  const dialog = page.getByRole("dialog", { name: "Camiseta do teste" });
  await page.getByLabel("Escolher imagem").setInputFiles({
    buffer: solidPng(900, 600),
    mimeType: "image/png",
    name: "foto.png",
  });
  await expect(
    page.getByRole("button", {
      name: "Área de recorte. Arraste ou use as setas para ajustar.",
    })
  ).toBeVisible();

  await setLabNetwork(page, false);
  await expect(dialog.getByText("Sem conexão.", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Tentar agora" })
  ).toBeVisible();
  await dialog.getByRole("tab", { name: "Dados" }).click();
  const save = dialog.getByRole("button", { name: "Salvar alterações" });
  await expect(save).toHaveAttribute("aria-disabled", "true");
  await expect(save).toHaveAccessibleDescription("Não dá para salvar agora.");
  await save.click({ force: true });
  // the picked image and its crop are still there, on the device
  await dialog.getByRole("tab", { name: "Imagens" }).click();
  await expect(
    page.getByRole("button", {
      name: "Área de recorte. Arraste ou use as setas para ajustar.",
    })
  ).toBeVisible();
  await dialog.getByRole("tab", { name: "Dados" }).click();
  await page.getByLabel("Nome do produto").fill("Camiseta offline");
  await page.getByLabel("Nome do produto").press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(updates).toBe(0);

  await setLabNetwork(page, true);
  await expect(dialog.getByText("Sem conexão.", { exact: true })).toHaveCount(
    0
  );
  await expect(save).not.toHaveAttribute("aria-disabled", "true");
});

test("sem internet, o produto novo continua num passo só e cadastrar funciona no aparelho", async ({
  page,
}, testInfo) => {
  onlyDesktop(testInfo.project.name);
  await openProductsLab(page);
  await setLabNetwork(page, false);
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Novo produto" });
  await expect(
    dialog.getByText("Cadastrar funciona e é enviado depois.")
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Tentar agora" })
  ).toHaveCount(0);
  await expect(dialog.getByRole("tablist")).toHaveCount(0);
  await page.getByLabel("Nome do produto").fill("Boné de lona");
  await page.getByLabel("Quantos você tem agora").fill("3");
  const create = dialog.getByRole("button", { name: "Cadastrar produto" });
  await expect(create).not.toHaveAttribute("aria-disabled", "true");
  await create.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.locator("[data-product-id]").filter({ hasText: "Boné de lona" })
  ).toContainText("Aguardando envio");
});

test("o produto que sai da lista com o diálogo aberto fecha o diálogo, sem virar um produto novo", async ({
  page,
}) => {
  const shirt = product(1, "Camiseta do teste");
  const catalog = { products: [shirt] as unknown[] };
  await openServerScreen(page, {
    lists: [(route) => answer(catalog.products)(route)],
    others: {
      ...variantsOf,
      "product/setVariantSku": (route) =>
        route.fulfill(
          rpc(
            {
              code: "CONFLICT",
              data: undefined,
              defined: false,
              message: "Conflict",
              status: 409,
            },
            409
          )
        ),
    },
  });
  await rowOf(page, "Camiseta do teste").click();
  await page.getByLabel("Nome do produto").fill("Camiseta mudada");
  // archived elsewhere: the next read of the list no longer has it ("Atualizar variantes" reads the list again)
  catalog.products = [];
  await page.getByRole("tab", { name: "Variantes" }).click();
  const skuSection = page.getByRole("region", { name: "SKU das variantes" });
  await skuSection.getByRole("textbox").fill("CAM-1");
  await skuSection.getByRole("button", { name: "Salvar SKU" }).click();
  await skuSection.getByRole("button", { name: "Atualizar variantes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Nenhum produto ainda")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Novo produto" })).toHaveCount(
    0
  );
});

const ADD_ALL_COMBINATIONS = /^Adicionar todas as combinações/;
const REMOVE_COMBINATION = /^Remover combinação/;

test("variantes: 'Adicionar todas as combinações' põe 12 linhas no rascunho em um toque, nada é enviado antes de 'Salvar variantes', e acima de 50 não acrescenta nenhuma", async ({
  page,
}) => {
  const sent: { variants: { values: Record<string, string> }[] }[] = [];
  await openServerScreen(page, {
    lists: [answer([product(1, "Camiseta do teste")])],
    others: {
      "product/configureVariants": (route) => {
        const body = route.request().postDataJSON();
        sent.push(body.json ?? body);
        const variants = (body.json ?? body).variants as {
          values: Record<string, string>;
        }[];
        return route.fulfill(
          rpc({
            configuration: {
              ...CONFIGURATION,
              configured: true,
              productVersion: 2,
              variants: variants.map((variant, index) => ({
                id: id(40 + index),
                isDefault: false,
                listPrice: null,
                sku: null,
                values: Object.entries(variant.values).map(
                  ([optionName, optionValueName]) => ({
                    optionName,
                    optionValueName,
                  })
                ),
                version: 1,
              })),
            },
            product: { ...product(1, "Camiseta do teste"), version: 2 },
          })
        );
      },
      "product/getVariants": (route) => route.fulfill(rpc(CONFIGURATION)),
    },
  });
  await menuOf(page, "Camiseta do teste").click();
  await page.getByRole("menuitem", { name: "Variantes" }).click();
  await page.getByRole("checkbox", { name: "Cor" }).click();
  await page.getByRole("checkbox", { name: "Tamanho" }).click();
  const colors = page.getByLabel("Valores de Cor");
  const sizes = page.getByLabel("Valores de Tamanho");
  const addAll = page.getByRole("button", {
    name: ADD_ALL_COMBINATIONS,
  });

  await test.step("acima de 50 (6 × 9 = 54): nada entra, diz quantas e o limite", async () => {
    await colors.fill(
      Array.from({ length: 6 }, (_, n) => `Cor ${n}`).join("\n")
    );
    await sizes.fill(Array.from({ length: 9 }, (_, n) => `T${n}`).join("\n"));
    await expect(addAll).toHaveText("Adicionar todas as combinações (54)");
    await addAll.click();
    await expect(
      page.getByText(
        "Seriam 54 combinações e o limite é 50 por produto. Nenhuma foi adicionada."
      )
    ).toBeVisible();
    await expect(
      page.getByText("Nenhuma combinação adicionada.")
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: REMOVE_COMBINATION })
    ).toHaveCount(0);
  });

  await test.step("3 cores × 4 tamanhos: um toque para as 12 (AC-3), só no rascunho", async () => {
    await colors.fill("Preta\nBranca\nAzul");
    await sizes.fill("P\nM\nG\nGG");
    await expect(
      page.getByText("Seriam 54 combinações", { exact: false })
    ).toHaveCount(0);
    await addAll.click();
    await expect(
      page.getByRole("button", { name: "Remover combinação 12" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Remover combinação 13" })
    ).toHaveCount(0);
    await expect(addAll).toHaveText("Adicionar todas as combinações");
    expect(sent).toEqual([]);
  });

  await test.step("outro toque não repete nenhuma", async () => {
    await addAll.click();
    await expect(
      page.getByText("Todas as combinações já estão na lista.")
    ).toBeVisible();
    expect(sent).toEqual([]);
  });

  await test.step("'Salvar variantes' envia as 12 (o segundo toque do AC-3)", async () => {
    await page.getByRole("button", { name: "Salvar variantes" }).click();
    await expect(
      page.getByText("Variantes configuradas e salvas.")
    ).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.variants).toHaveLength(12);
    expect(sent[0]?.variants[0]?.values).toEqual({ color: "Preta", size: "P" });
    expect(sent[0]?.variants[11]?.values).toEqual({
      color: "Azul",
      size: "GG",
    });
  });
});

test("Novo produto a 360 x 740: o formulário em seções cresce só o que valem as legendas e os fios, e 'Cadastrar produto' segue à vista", async ({
  page,
}) => {
  await page.setViewportSize({ height: 740, width: 360 });
  await openServerScreen(page, { lists: [answer([])] });
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  const form = page.locator("#product-form");
  await expect(form).toBeVisible();
  await expect(form.getByRole("group", { name: "Produto" })).toBeVisible();
  await expect(
    form.getByRole("group", { name: "Preço e estoque" })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cadastrar produto" })
  ).toBeInViewport({ ratio: 1 });

  const measured = await form.evaluate((element) => {
    const height = (node: Element) => node.getBoundingClientRect().height;
    const gap = Number.parseFloat(getComputedStyle(element).rowGap);
    const legends = [
      ...element.querySelectorAll("fieldset > legend:not(.sr-only)"),
    ].map((legend) => {
      const margin = Number.parseFloat(getComputedStyle(legend).marginBottom);
      return height(legend) + margin;
    });
    const separators = element.querySelectorAll(
      "[data-slot=field-separator]"
    ).length;
    const fields = [
      ...element.querySelectorAll("fieldset > [data-slot=field]"),
    ].filter((node) => height(node) > 0);
    const collapsible = element.querySelector("[data-slot=collapsible]");
    const hint = element.querySelector(":scope > p");
    const rowsBefore = fields.length + 2;
    const fieldHeights = fields.reduce((sum, node) => sum + height(node), 0);
    const detailsHeight =
      (collapsible ? height(collapsible) : 0) + (hint ? height(hint) : 0);
    return {
      before: fieldHeights + detailsHeight + gap * (rowsBefore - 1),
      chrome:
        legends.reduce((sum, value) => sum + value, 0) + separators * (gap + 1),
      height: height(element),
      separators,
    };
  });
  expect(measured.separators).toBe(2);
  expect(measured.height - measured.before).toBeLessThanOrEqual(
    measured.chrome + 1
  );
});

test("Novo produto: o nome da seção pesa 600 e o rótulo do campo 500", async ({
  page,
}) => {
  await openServerScreen(page, { lists: [answer([])] });
  await page.getByRole("button", { name: "Novo produto" }).first().click();
  const form = page.locator("#product-form");
  await expect(form.getByLabel("Nome do produto")).toBeVisible();
  const weightOf = (locator: ReturnType<Page["locator"]>) =>
    locator.evaluate((element) => getComputedStyle(element).fontWeight);
  const sections = await Promise.all(
    ["Produto", "Preço e estoque"].map((name) =>
      weightOf(
        form.getByRole("group", { exact: true, name }).locator("> legend")
      )
    )
  );
  expect(sections).toEqual(["600", "600"]);
  expect(
    await weightOf(form.locator("label", { hasText: "Nome do produto" }))
  ).toBe("500");
});
