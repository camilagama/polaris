/// <reference lib="dom" />
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { serveLabWorker, WORKER_MARK } from "./worker-mark";

/**
 * The frame of the stock list is a registry list: 56 rem (896 px) on a wide window, so the name on the left and the
 * buttons on the right do not sit a whole screen apart, and the row (48 rem container) keeps its three columns.
 */
const NOW = new Date("2026-10-14T12:00:00-03:00");
const FRAME_MAX_PIXELS = 896;
const ROW_LINE_REM = 48;
const SIDEBAR_REM = 16;
const NAME_MAX_LINES = 2;
const HEIGHT = 800;

const BASE = {
  isDefaultVariant: false,
  listPrice: "50.00",
  movingAverageCost: "62.400000",
  productStatus: "active",
  quantity: 3,
  sku: null,
  updatedAt: NOW.toISOString(),
  values: [{ optionName: "tamanho", optionValueName: "42" }],
  version: 1,
};
const id = (suffix: number) => `0199c2d0-0000-7000-8000-0000000001${suffix}`;
const LONGEST_NAME = "Meia esportiva de algodão com nome bem comprido";
const ENTRIES = [
  {
    ...BASE,
    productId: id(10),
    productName: "Calça jeans",
    variantId: id(11),
  },
  {
    ...BASE,
    movingAverageCost: null,
    productId: id(20),
    productName: "Camiseta do teste",
    quantity: 5,
    sku: "CAM-AZ-M",
    values: [{ optionName: "cor", optionValueName: "Azul" }],
    variantId: id(21),
  },
  {
    ...BASE,
    productId: id(30),
    productName: LONGEST_NAME,
    quantity: 0,
    variantId: id(31),
  },
];

const rpc = (body: unknown) => ({
  body: JSON.stringify({ json: body, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openStock(page: Page, width: number) {
  await page.setViewportSize({ height: HEIGHT, width });
  await page.route("**/rpc/inventory/listBalances", (route) =>
    route.fulfill(rpc({ entries: ENTRIES, nextCursor: null }))
  );
  await serveLabWorker(page);
  await page.clock.setFixedTime(NOW);
  await page.goto("/offline-screens-lab?screen=stock");
  await page.getByLabel("Usuário").fill(`user-${crypto.randomUUID()}`);
  await page.getByRole("button", { exact: true, name: "Iniciar" }).click();
  await expect(page.getByTestId("message")).toContainText(
    "Iniciar: ok (ready)",
    { timeout: 20_000 }
  );
  await expect(
    page.getByRole("heading", { exact: true, name: "Estoque" })
  ).toBeVisible();
  await expect(page.getByRole("listitem").first()).toBeVisible();
  await expect(page.locator("[data-stock-action]")).toHaveCount(
    ENTRIES.length * 3
  );
}

/** The lateral of the shell, which the lab does not draw: 16 rem taken from the left of the content. */
async function openSidebar(page: Page) {
  await page.addStyleTag({
    content: `body { box-sizing: border-box; padding-left: ${SIDEBAR_REM}rem; }`,
  });
}

function measure(page: Page) {
  return page.evaluate(() => {
    const frame = document.querySelector("[data-list-block]");
    const list = frame?.querySelector("ul[aria-labelledby]");
    if (frame === null || list === null || list === undefined) {
      throw new Error("the list is not on the screen");
    }
    const rows = [...list.children].map((row) => {
      const figures = row.querySelector("dl");
      const group = row.querySelector('[data-slot="button-group"]');
      const link = row.querySelector<HTMLAnchorElement>('a[href^="/products"]');
      const style = getComputedStyle(row);
      const rem = Number.parseFloat(
        getComputedStyle(document.documentElement).fontSize
      );
      const lines = new Set<number>();
      if (link !== null) {
        const range = document.createRange();
        range.selectNodeContents(link);
        for (const rect of range.getClientRects()) {
          lines.add(Math.round(rect.top));
        }
      }
      return {
        containerRem:
          (row.clientWidth -
            Number.parseFloat(style.paddingLeft) -
            Number.parseFloat(style.paddingRight)) /
          rem,
        figuresBottom: figures?.getBoundingClientRect().bottom ?? Number.NaN,
        groupTop: group?.getBoundingClientRect().top ?? Number.NaN,
        name: link?.textContent ?? "",
        nameLines: lines.size,
        right: row.getBoundingClientRect().right,
      };
    });
    const frameBox = frame.getBoundingClientRect();
    return {
      frameRight: frameBox.right,
      frameWidth: frameBox.width,
      parentWidth: frame.parentElement?.getBoundingClientRect().width ?? 0,
      rows,
    };
  });
}

for (const width of [1280, 1600]) {
  test(`a ${width} px a moldura da lista mede no máximo 56 rem e as linhas ficam dentro dela, em três colunas`, async ({
    page,
  }) => {
    await openStock(page, width);
    const { frameRight, frameWidth, rows } = await measure(page);
    expect(frameWidth).toBeLessThanOrEqual(FRAME_MAX_PIXELS + 0.5);
    expect(
      frameWidth,
      "a moldura usa a largura que tem, não encolheu"
    ).toBeGreaterThan(FRAME_MAX_PIXELS - 1);
    expect(rows).toHaveLength(ENTRIES.length);
    for (const row of rows) {
      expect(row.right).toBeLessThanOrEqual(frameRight + 0.5);
      expect(row.containerRem).toBeGreaterThanOrEqual(ROW_LINE_REM);
      expect(
        row.groupTop,
        `${row.name}: os botões ficam ao lado dos valores`
      ).toBeLessThan(row.figuresBottom);
    }
  });
}

test("a 1280 px, com a lateral aberta, a linha segue em três colunas e o nome mais longo usa no máximo duas linhas", async ({
  page,
}) => {
  await openStock(page, 1280);
  await openSidebar(page);
  const { frameWidth, rows } = await measure(page);
  expect(frameWidth).toBeLessThanOrEqual(FRAME_MAX_PIXELS + 0.5);
  const longest = rows.find((row) => row.name === LONGEST_NAME);
  expect(longest, "o nome mais longo do fixture está na lista").toBeDefined();
  expect(longest?.nameLines).toBeLessThanOrEqual(NAME_MAX_LINES);
  for (const row of rows) {
    expect(
      row.containerRem,
      `${row.name}: o contêiner da linha tem 48 rem ou mais`
    ).toBeGreaterThanOrEqual(ROW_LINE_REM);
    expect(row.groupTop).toBeLessThan(row.figuresBottom);
    expect(row.nameLines).toBeLessThanOrEqual(NAME_MAX_LINES);
  }
});

for (const [width, withSidebar] of [
  [1024, true],
  [760, false],
  [360, false],
] as const) {
  test(`a ${width} px${withSidebar ? " com a lateral aberta" : ""} a moldura é menor que 56 rem e ocupa a largura do conteúdo`, async ({
    page,
  }) => {
    await openStock(page, width);
    if (withSidebar) {
      await openSidebar(page);
    }
    const { frameWidth, parentWidth } = await measure(page);
    expect(frameWidth).toBeLessThan(FRAME_MAX_PIXELS);
    expect(
      frameWidth,
      "a moldura ocupa a largura do contêiner em que está"
    ).toBeGreaterThanOrEqual(parentWidth - 1);
  });
}
