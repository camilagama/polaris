/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The tabs Categorias and Recorrentes of Despesas, and the list Despesas do período of Lançamentos in its three states,
 * keep to the 56 rem frame of the registry lists (Produtos, Clientes): from 1280 px up none of them is wider than 896 px.
 * Below the frame, at 760 and 360 px (and 320 px for the two tabs), the root fills its panel as before.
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

const EXPENSES = [
  ["Aluguel", "800.00", "operational", 1],
  ["Anúncio do mês", "250.00", "commercial", 0],
].map(([description, amount, categoryGroup, category], index) => ({
  amount,
  categoryGroup,
  categoryId: CATEGORIES[category as number]?.id,
  categoryName: CATEGORIES[category as number]?.name,
  competenceOn: "2026-10-01",
  createdAt: NOW,
  description,
  id: uuid(900 + index),
  organizationId: ORGANIZATION,
  payee: null,
  recurringRuleId: null,
  saleId: null,
  status: "active",
  updatedAt: NOW,
  version: 1,
  voidedAt: null,
}));

interface ListAnswer {
  count: number;
  expenses: typeof EXPENSES;
  total: string;
}
const EMPTY_LIST: ListAnswer = { count: 0, expenses: [], total: "0.00" };
const FULL_LIST: ListAnswer = {
  count: EXPENSES.length,
  expenses: EXPENSES,
  total: "1050.00",
};

async function openExpenses(
  page: Page,
  { width }: { width: number },
  categoriesGate?: Promise<void>,
  {
    list = EMPTY_LIST,
    listGate,
  }: { list?: ListAnswer; listGate?: Promise<void> } = {}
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
        await listGate;
        return route.fulfill(answer({ ...list, nextCursor: null }));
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

const listFrame = (page: Page) =>
  page
    .locator("[data-list-block]")
    .filter({ has: page.locator("#expense-list-title") });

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

for (const width of WIDE) {
  test(`a lista Despesas do período mede no máximo 56 rem a ${width} px, com linhas, carregando e vazia, sem mudar de largura`, async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openExpenses(page, { width }, undefined, {
      list: FULL_LIST,
      listGate: gate,
    });
    const frame = listFrame(page);
    await expect(frame).toBeVisible();
    const loadingWidth = await widthOf(frame);
    expect(loadingWidth).toBeLessThanOrEqual(FRAME_MAX);
    expect(loadingWidth).toBeGreaterThan(FRAME_MAX - SUBPIXEL);

    release();
    await expect(page.getByText("Anúncio do mês")).toBeVisible();
    const rowsWidth = await widthOf(frame);
    expect(rowsWidth).toBeLessThanOrEqual(FRAME_MAX);
    expect(Math.abs(rowsWidth - loadingWidth)).toBeLessThanOrEqual(SUBPIXEL);
    const row = frame.getByRole("listitem").first();
    const value = row.getByText("R$ 800,00");
    const frameBox = await frame.boundingBox();
    const valueBox = await value.boundingBox();
    expect(frameBox).not.toBeNull();
    expect(valueBox).not.toBeNull();
    const frameRight = (frameBox as { width: number; x: number }).x + rowsWidth;
    const valueRight =
      (valueBox as { width: number; x: number }).x +
      (valueBox as { width: number }).width;
    expect(valueRight).toBeLessThanOrEqual(frameRight);
  });

  test(`a lista Despesas do período vazia mede 56 rem a ${width} px`, async ({
    page,
  }) => {
    await openExpenses(page, { width });
    const frame = listFrame(page);
    await expect(
      page.getByText("Nenhuma despesa neste período.")
    ).toBeVisible();
    expect(await widthOf(frame)).toBeLessThanOrEqual(FRAME_MAX);
    expect(await widthOf(frame)).toBeGreaterThan(FRAME_MAX - SUBPIXEL);
  });
}

for (const width of [760, 360] as const) {
  test(`a lista Despesas do período enche o painel a ${width} px`, async ({
    page,
  }) => {
    await openExpenses(page, { width }, undefined, { list: FULL_LIST });
    const frame = listFrame(page);
    await expect(page.getByText("Anúncio do mês")).toBeVisible();
    const parent = await frame.evaluate(
      (node) => node.parentElement?.getBoundingClientRect().width ?? 0
    );
    const own = await widthOf(frame);
    expect(own).toBeLessThan(FRAME_MAX + SUBPIXEL);
    expect(Math.abs(own - parent)).toBeLessThanOrEqual(SUBPIXEL);
  });
}
