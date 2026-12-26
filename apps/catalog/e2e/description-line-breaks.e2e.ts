/// <reference lib="dom" />
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  PRODUCT_DESCRIPTION_LINES,
  PRODUCT_WITH_LINES,
  PRODUCT_WITH_LONG_TEXT,
  STORE_DESCRIPTION_LINES,
} from "./fixtures/public-catalog-reader";

/**
 * The description of the store and of the product keeps the lines the owner typed, measured in the browser on the
 * Worker built over fixture stores: the height of the paragraph is the number of typed lines, so a lost break and a
 * space of the markup that started to show both fail.
 */
const FIXTURE = "http://127.0.0.1:5176";
const STORE = `${FIXTURE}/linhas`;
const PRODUCT = `${STORE}/p/${PRODUCT_WITH_LINES}`;
const WIDTHS = [320, 360, 1280] as const;

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => !("$_TSR" in self));
  await expect(page.locator("main.page h1")).toBeVisible();
}

const linesOf = (paragraph: Locator) =>
  paragraph.evaluate(
    (element) =>
      element.getBoundingClientRect().height /
      Number.parseFloat(getComputedStyle(element).lineHeight)
  );

// against clientWidth: an emulated phone grows innerWidth along with the content that overflows
const fitsTheWidth = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth
  );

const DESCRIPTIONS = [
  {
    of: "da loja",
    selector: ".store-header p:not(.contacts)",
    text: STORE_DESCRIPTION_LINES,
    url: STORE,
  },
  {
    of: "do produto",
    selector: ".product-info > p:not(.single-price)",
    text: PRODUCT_DESCRIPTION_LINES,
    url: PRODUCT,
  },
] as const;

for (const width of WIDTHS) {
  test.describe(`a ${width} px`, () => {
    test.use({ viewport: { height: 740, width } });

    for (const { of, selector, text, url } of DESCRIPTIONS) {
      test(`a descrição ${of} mantém as linhas digitadas, com a linha em branco`, async ({
        page,
      }) => {
        await open(page, url);
        const description = page.locator(selector);
        expect(await description.innerText()).toBe(text);
        expect(await description.textContent()).toBe(text);
        expect(await linesOf(description)).toBe(text.split("\n").length);
        expect(await fitsTheWidth(page)).toBe(true);
      });
    }

    test("uma palavra sem espaço continua quebrando, sem rolagem lateral", async ({
      page,
    }) => {
      for (const url of [
        `${FIXTURE}/nome-longo`,
        `${FIXTURE}/nome-longo/p/${PRODUCT_WITH_LONG_TEXT}`,
      ]) {
        // biome-ignore lint/performance/noAwaitInLoops: one page at a time, for a readable failure
        await open(page, url);
        expect(await fitsTheWidth(page), url).toBe(true);
      }
    });
  });
}

test("uma descrição de uma linha segue em uma linha", async ({ page }) => {
  await page.setViewportSize({ height: 800, width: 1280 });
  await open(page, `${FIXTURE}/pouco`);
  expect(await linesOf(page.locator(".store-header p:not(.contacts)"))).toBe(1);
});

test("contatos e preço não passam a mostrar espaços do HTML", async ({
  page,
}) => {
  await open(page, STORE);
  await expect(page.locator(".contacts")).toHaveCSS("white-space", "normal");
  await open(page, PRODUCT);
  await expect(page.locator(".single-price")).toHaveCSS(
    "white-space",
    "normal"
  );
});
