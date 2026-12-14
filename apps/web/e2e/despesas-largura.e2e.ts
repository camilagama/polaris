/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The tabs Categorias and Recorrentes of Despesas keep to the 56 rem frame of the registry lists (Produtos, Clientes):
 * from 1280 px up neither root, nor the loading frame of the categories, is wider than 896 px. Below the frame, at 760,
 * 360 and 320 px, the root fills its panel as before.
 */
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "the widths are measured in Chromium"
);

const FRAME_MAX = 896;
const SUBPIXEL = 1;
const ORGANIZATION = "0199c2d0-0000-7000-8000-00000000a001";
const NOW = "2026-10-14T12:00:00.000Z";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const LOADING_FRAME = "Categorias de despesa";

const CATEGORIES = [
  ["commercial", "Marketing"],
  ["operational", "Aluguel"],
].map(([groupKey, name], index) => ({
  archivedAt: null,
  createdAt: NOW,
  groupKey,
  id: uuid(index + 1),
  name,
  organizationId: ORGANIZATION,
  status: "active",
  systemKey: null,
  updatedAt: NOW,
  version: 1,
}));

const RULES = CATEGORIES.map((category, index) => ({
  amount: "1500.50",
  archivedAt: null,
  categoryGroup: category.groupKey,
  categoryId: category.id,
  categoryName: category.name,
  createdAt: NOW,
  description: `Recorrente ${index + 1}`,
  endsOn: null,
  frequency: "monthly",
  generatedCount: 1,
  id: uuid(700 + index),
  nextOccurrenceOn: "2026-11-14",
  organizationId: ORGANIZATION,
  payee: null,
  startsOn: "2026-10-14",
  status: "active",
  updatedAt: NOW,
  version: 1,
}));

const answer = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openExpenses(
  page: Page,
  { width }: { width: number },
  categoriesGate?: Promise<void>
) {
  await page.setViewportSize({ height: 800, width });
  await page.clock.setFixedTime(new Date(NOW));
  await serveLabWorker(page);
  await page.route("**/rpc/**", async (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    switch (procedure) {
      case "expense/listCategories":
        await categoriesGate;
        return route.fulfill(answer({ categories: CATEGORIES }));
      case "expense/list":
        return route.fulfill(
          answer({ count: 0, expenses: [], nextCursor: null, total: "0.00" })
        );
      case "expense/listRules":
        return route.fulfill(answer({ rules: RULES }));
      default:
        return route.fulfill({
          ...answer({ code: "NOT_FOUND" }),
          status: 404,
        });
    }
  });
  await page.goto("/offline-screens-lab?screen=expenses");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(
    page.getByRole("heading", { exact: true, level: 1, name: "Despesas" })
  ).toBeVisible({ timeout: 20_000 });
}

const panelOf = (page: Page, tab: "Categorias" | "Recorrentes") =>
  page.getByRole("tabpanel", { name: tab });
const rootOf = (panel: Locator) => panel.locator(":scope > *").first();
const groupBlock = (page: Page, key: string) =>
  page
    .locator("[data-list-block]")
    .filter({ has: page.locator(`#expense-group-${key}`) });

async function widthOf(target: Locator): Promise<number> {
  const box = await target.boundingBox();
  expect(box, "the element is laid out").not.toBeNull();
  return (box as { width: number }).width;
}

async function openTab(page: Page, tab: "Categorias" | "Recorrentes") {
  await page.getByRole("tab", { name: tab }).click();
  await expect(panelOf(page, tab)).toBeVisible();
}

const WIDE = [1280, 1600] as const;
const NARROW = [760, 360, 320] as const;

for (const width of WIDE) {
  test(`Categorias e Recorrentes medem no máximo 56 rem a ${width} px`, async ({
    page,
  }) => {
    await openExpenses(page, { width });

    await openTab(page, "Categorias");
    await expect(groupBlock(page, "operational")).toBeVisible();
    const categories = panelOf(page, "Categorias");
    expect(await widthOf(rootOf(categories))).toBeLessThanOrEqual(FRAME_MAX);
    expect(await widthOf(categories)).toBeGreaterThan(FRAME_MAX);
    expect(await widthOf(groupBlock(page, "operational"))).toBeLessThanOrEqual(
      FRAME_MAX
    );

    await openTab(page, "Recorrentes");
    await expect(page.getByText("Recorrente 2")).toBeVisible();
    const rules = panelOf(page, "Recorrentes");
    expect(await widthOf(rootOf(rules))).toBeLessThanOrEqual(FRAME_MAX);
    expect(await widthOf(rules)).toBeGreaterThan(FRAME_MAX);
  });
}

test("a moldura de Categorias carregando mede o mesmo que a dos grupos", async ({
  page,
}) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await openExpenses(page, { width: 1280 }, gate);
  await openTab(page, "Categorias");
  const loading = page.getByRole("region", { name: LOADING_FRAME });
  await expect(loading).toBeVisible();
  const loadingWidth = await widthOf(loading);
  expect(loadingWidth).toBeLessThanOrEqual(FRAME_MAX);

  release();
  const group = groupBlock(page, "operational");
  await expect(group).toBeVisible();
  await expect(loading).toHaveCount(0);
  expect(Math.abs((await widthOf(group)) - loadingWidth)).toBeLessThanOrEqual(
    SUBPIXEL
  );
});

for (const width of NARROW) {
  test(`Categorias e Recorrentes enchem o painel a ${width} px`, async ({
    page,
  }) => {
    await openExpenses(page, { width });

    await openTab(page, "Categorias");
    await expect(groupBlock(page, "operational")).toBeVisible();
    const categories = panelOf(page, "Categorias");
    const categoriesPanel = await widthOf(categories);
    expect(categoriesPanel).toBeLessThan(FRAME_MAX);
    expect(
      Math.abs((await widthOf(rootOf(categories))) - categoriesPanel)
    ).toBeLessThanOrEqual(SUBPIXEL);

    await openTab(page, "Recorrentes");
    await expect(page.getByText("Recorrente 2")).toBeVisible();
    const rules = panelOf(page, "Recorrentes");
    const rulesPanel = await widthOf(rules);
    expect(rulesPanel).toBeLessThan(FRAME_MAX);
    expect(
      Math.abs((await widthOf(rootOf(rules))) - rulesPanel)
    ).toBeLessThanOrEqual(SUBPIXEL);
  });
}
