/// <reference lib="dom" />
import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { activateByKeyboard, expectFocusRing } from "./focus-ring";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The ring of a title that a tab hides (DESIGN.md "Foco que o código move"): when "Tentar novamente" goes away and the
 * code takes the focus to the title that only a screen reader sees, the panel of the open tab draws the outline it
 * already draws for Tab. The real route, with the API answered by the test.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();

const rpc = (json: unknown, status = 200) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status,
});
const refusal = rpc(
  {
    code: "INTERNAL_SERVER_ERROR",
    data: undefined,
    defined: false,
    message: "Internal server error",
    status: 500,
  },
  500
);

const PRODUCT = {
  archivedAt: null,
  categoryId: null,
  createdAt: STAMP,
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Camiseta do teste",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
  version: 1,
};
const CATEGORY = {
  archivedAt: null,
  createdAt: STAMP,
  id: "0199c2d0-0000-7000-8000-000000000041",
  name: "Camisetas",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
  version: 1,
};
const PLAN = {
  accessEndsAt: null,
  cycleMonths: null,
  kept: { historyMonths: 3, products: 18, sales: 47 },
  limits: { goals: 1, images: 50, variants: 50 },
  method: null,
  nextCharge: null,
  offer: {
    methods: ["card"],
    prices: [{ amount: "24.90", cycleMonths: 1 }],
  },
  recovery: null,
  refund: null,
  refundPending: false,
  refundWindowEndedOn: null,
  renewalCancelled: false,
  resubscribeFrom: null,
  state: "free",
  trialAvailable: true,
  usage: { goals: 1, images: 12, variants: 38 },
};

interface Screen {
  /** The read that fails until the person tries again, and what it then answers. */
  answer: unknown;
  /** The name of the hidden title and of the tab that hides it. */
  name: string;
  path: string;
  procedure: string;
  /** What shows once the read came back. */
  ready: (page: Page) => Locator;
  tab: string;
}

const PRODUCTS: Screen = {
  answer: { products: [PRODUCT] },
  name: "Produtos",
  path: "/products",
  procedure: "product/list",
  ready: (page) => page.getByText("Camiseta do teste"),
  tab: "Produtos",
};
const CATEGORIES: Screen = {
  answer: { categories: [CATEGORY] },
  name: "Categorias",
  path: "/products?aba=categorias",
  procedure: "category/list",
  ready: (page) => page.getByText("Camisetas"),
  tab: "Categorias",
};
const PAYMENT_PROFILES: Screen = {
  answer: { profiles: [] },
  name: "Formas de receber",
  path: "/configuracoes?aba=formas-de-receber",
  procedure: "paymentProfile/list",
  ready: (page) => page.getByText("Nenhuma forma de receber cadastrada"),
  tab: "Formas de receber",
};
const STOCK_ALERT: Screen = {
  answer: { lowStockThreshold: 3 },
  name: "Estoque",
  path: "/configuracoes?aba=estoque",
  procedure: "stockSettings/get",
  ready: (page) => page.getByLabel("Avisar quando restarem até"),
  tab: "Estoque",
};
const SUBSCRIPTION: Screen = {
  answer: PLAN,
  name: "Assinatura",
  path: "/configuracoes?aba=assinatura",
  procedure: "billing/readPlan",
  ready: (page) => page.locator("#subscription-plan-title"),
  tab: "Assinatura",
};

/** Opens the screen with its read failing, and waits for "Tentar novamente"; `recover` makes the next read answer. */
async function openFailing(page: Page, screen: Screen) {
  const server: { up: boolean } = { up: false };
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({
        session: { id: "s" },
        user: { email: "dona@exemplo.test", id: "u", name: "Ana Dona" },
      }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await serveHealth(page);
  await page.route("**/rpc/**", (route: Route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure === "organization/listMine") {
      return route.fulfill(
        rpc({ billingSelfService: true, organizations: [ORGANIZATION] })
      );
    }
    if (procedure === screen.procedure) {
      return route.fulfill(server.up ? rpc(screen.answer) : refusal);
    }
    if (procedure === "category/list") {
      return route.fulfill(rpc({ categories: [] }));
    }
    return route.abort("internetdisconnected");
  });
  await page.goto(screen.path);
  const retry = page
    .getByRole("alert")
    .getByRole("button", { name: "Tentar novamente" });
  // the read tries again by itself (~1.5 s and ~4 s) before the screen says it failed
  await expect(retry).toBeVisible({ timeout: 15_000 });
  return {
    recover: () => {
      server.up = true;
    },
    retry,
  };
}

const titleOf = (page: Page, screen: Screen) =>
  page.getByRole("heading", { exact: true, level: 2, name: screen.name });
const tabOf = (page: Page, screen: Screen) =>
  page.getByRole("tab", { exact: true, name: screen.tab });
const panelOf = (page: Page, screen: Screen) =>
  page.getByRole("tabpanel", { exact: true, name: screen.tab });

const outlineOf = (target: Locator) =>
  target.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      color: style.outlineColor,
      offset: style.outlineOffset,
      radius: style.borderTopLeftRadius,
      style: style.outlineStyle,
      width: style.outlineWidth,
    };
  });

const focusedMarkup = (page: Page) =>
  page.evaluate(() => document.activeElement?.outerHTML ?? "");

/** How far the outline reaches past the box of the panel: 3 px of line and 2 px of offset. */
const RING_REACH = 5;

/** The whole ring is inside the window and it did not make the page scroll sideways. */
async function expectRingInsideWindow(panel: Locator) {
  const room = await panel.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const root = document.documentElement;
    return {
      left: box.left,
      right: root.clientWidth - box.right,
      sideways: root.scrollWidth - root.clientWidth,
    };
  });
  expect(room.left).toBeGreaterThanOrEqual(RING_REACH);
  expect(room.right).toBeGreaterThanOrEqual(RING_REACH);
  expect(room.sideways).toBe(0);
}

/** The retry by keyboard: the focus lands on the hidden title and the panel of its tab draws the ring of Tab. */
async function expectRingOnPanel(page: Page, screen: Screen) {
  const { recover, retry } = await openFailing(page, screen);
  recover();
  await activateByKeyboard(page, retry);
  await expect(screen.ready(page)).toBeVisible();

  const title = titleOf(page, screen);
  const panel = panelOf(page, screen);
  await expect(title).toBeFocused();
  await expectRing(panel);
  const fromTitle = await outlineOf(panel);
  await expectRingInsideWindow(panel);
  // the title stays for a screen reader only, and the tab of the strip has no ring
  expect((await title.boundingBox())?.width).toBeLessThanOrEqual(1);
  await expect(tabOf(page, screen)).toHaveCSS("outline-style", "none");
  await page.keyboard.press("Tab");
  const afterTitle = await focusedMarkup(page);
  await expect(panel).toHaveCSS("outline-style", "none");

  // the same ring and the same next stop as a panel reached with Tab from its own tab
  await tabOf(page, screen).focus();
  await page.keyboard.press("Tab");
  await expectFocusRing(panel);
  expect(await outlineOf(panel)).toEqual(fromTitle);
  await page.keyboard.press("Tab");
  expect(await focusedMarkup(page)).toBe(afterTitle);
}

/** The ring of a panel that does not hold the focus itself. */
async function expectRing(panel: Locator) {
  await expect(panel).not.toBeFocused();
  await expect(panel).toHaveCSS("outline-style", "solid");
  await expect(panel).toHaveCSS("outline-width", "3px");
  await expect(panel).not.toHaveCSS("outline-color", "rgba(0, 0, 0, 0)");
}

const VIEWPORTS = [
  { height: 640, width: 320 },
  { height: 800, width: 1280 },
] as const;
const SCHEMES = [
  { name: "claro", scheme: "light" },
  { name: "escuro", scheme: "dark" },
] as const;

for (const screen of [PRODUCTS, CATEGORIES]) {
  for (const viewport of VIEWPORTS) {
    for (const { name, scheme } of SCHEMES) {
      test(`${screen.name} depois de "Tentar novamente" por teclado: o painel da aba mostra o anel a ${viewport.width} px, tema ${name}`, async ({
        page,
      }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await expectRingOnPanel(page, screen);
      });
    }
  }
}

for (const screen of [PAYMENT_PROFILES, STOCK_ALERT, SUBSCRIPTION]) {
  test(`Configurações, ${screen.tab}, a 1280 px: o painel da aba mostra o anel do título escondido`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 800, width: 1280 });
    await expectRingOnPanel(page, screen);
  });

  test(`Configurações, ${screen.tab}, a 360 px: o anel fica no título visível, não no painel`, async ({
    page,
  }) => {
    await page.setViewportSize({ height: 740, width: 360 });
    const { recover, retry } = await openFailing(page, screen);
    recover();
    await activateByKeyboard(page, retry);
    await expect(screen.ready(page)).toBeVisible();
    const title = titleOf(page, screen);
    await expect(title).toBeFocused();
    expect((await title.boundingBox())?.width).toBeGreaterThan(1);
    // the visible title draws the outline it always drew, on itself
    expect(
      await title.evaluate((element) => element.matches(":focus-visible"))
    ).toBe(true);
    await expect(title).not.toHaveCSS("outline-style", "none");
    await expect(page.getByRole("tabpanel")).toHaveCSS("outline-style", "none");
  });
}

test("outro controle do painel com o foco do teclado não acende o anel do painel", async ({
  page,
}) => {
  const { retry } = await openFailing(page, PRODUCTS);
  const panel = panelOf(page, PRODUCTS);
  await tabOf(page, PRODUCTS).focus();
  await page.keyboard.press("Tab");
  await expectFocusRing(panel);
  await page.keyboard.press("Tab");
  await expect(panel.locator(":focus-visible")).toHaveCount(1);
  await expect(panel).toHaveCSS("outline-style", "none");
  await retry.focus();
  await expect(panel).toHaveCSS("outline-style", "none");
});

for (const screen of [PRODUCTS, CATEGORIES, PAYMENT_PROFILES]) {
  test(`${screen.tab} depois de "Tentar novamente" com o mouse: o foco vai ao título e não há anel`, async ({
    page,
  }) => {
    const { recover, retry } = await openFailing(page, screen);
    recover();
    await retry.click();
    await expect(screen.ready(page)).toBeVisible();
    await expect(titleOf(page, screen)).toBeFocused();
    await expect(panelOf(page, screen)).toHaveCSS("outline-style", "none");
  });
}
