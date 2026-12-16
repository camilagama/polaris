/// <reference lib="dom" />
import { expect, type Page, test } from "@playwright/test";
import {
  PRODUCT_WITH_PHOTOS,
  SECOND_PAGE_CURSOR,
} from "./fixtures/public-catalog-reader";
import { servePhotos } from "./photos";

/**
 * Where the keyboard focus ends when the visitor changes page inside the public catalog, on the Worker built
 * over fixture stores. The links swap the page without a reload, so nothing else would tell a screen reader
 * that the page changed: the focus goes to the new page's title and the next Tab goes on from there.
 */
const FIXTURE = "http://127.0.0.1:5176";
const STORE = `${FIXTURE}/loja-horizonte`;
const PAGINATED = `${FIXTURE}/paginada`;
const SECOND_PAGE = /\?after=/;
const TITLE = "main h1";

async function open(page: Page, url: string) {
  await servePhotos(page);
  await page.goto(url);
  await page.waitForFunction(() => !("$_TSR" in self));
  await expect(page.locator(TITLE)).toBeVisible();
}

/** Presses Enter on a link reached by the keyboard: focus it first, so the click leaves the focus where a Tab would. */
async function follow(page: Page, name: string | RegExp) {
  const link = page.getByRole("link", { name });
  await link.focus();
  await page.keyboard.press("Enter");
}

async function expectTitleFocused(page: Page, text: string | RegExp) {
  const title = page.locator(TITLE);
  await expect(title).toHaveText(text);
  await expect(title).toBeFocused();
}

/** After one Tab: the focus is on the first control that comes after the title in the page. */
async function expectTabGoesToFirstControlAfterTitle(page: Page) {
  await page.keyboard.press("Tab");
  const landedOnIt = await page.evaluate(() => {
    const title = document.querySelector("main h1");
    const controls = [
      ...document.querySelectorAll(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ),
    ];
    const first = controls.find(
      (control) =>
        title !== null &&
        title.compareDocumentPosition(control) ===
          Node.DOCUMENT_POSITION_FOLLOWING
    );
    return first !== undefined && first === document.activeElement;
  });
  expect(landedOnIt).toBe(true);
}

test.describe("o foco quando a página muda dentro do catálogo", () => {
  test("loja → produto: o foco vai ao título do produto", async ({ page }) => {
    await open(page, STORE);
    await follow(page, "Camiseta básica");
    await expect(page).toHaveURL(new RegExp(`/p/${PRODUCT_WITH_PHOTOS}$`));
    await expectTitleFocused(page, "Camiseta básica");
    await expectTabGoesToFirstControlAfterTitle(page);
  });

  test("produto → loja: o foco vai ao título da loja", async ({ page }) => {
    await open(page, `${STORE}/p/${PRODUCT_WITH_PHOTOS}`);
    await follow(page, "Loja Horizonte");
    await expect(page).toHaveURL(STORE);
    await expectTitleFocused(page, "Loja Horizonte");
    await expectTabGoesToFirstControlAfterTitle(page);
  });

  test("Próxima página e Voltar ao início: o foco vai ao título da loja", async ({
    page,
  }) => {
    await open(page, PAGINATED);
    const firstNames = await page.locator(".card-name").allTextContents();
    await follow(page, "Próxima página");
    await expect(page).toHaveURL(SECOND_PAGE);
    await expect(page.locator(".card-name").first()).not.toHaveText(
      firstNames[0] ?? ""
    );
    await expectTitleFocused(page, "Loja Paginada");
    await expectTabGoesToFirstControlAfterTitle(page);

    await follow(page, "Voltar ao início");
    await expect(page).not.toHaveURL(SECOND_PAGE);
    await expect(page.locator(".card-name").first()).toHaveText(
      firstNames[0] ?? ""
    );
    await expectTitleFocused(page, "Loja Paginada");
    await expectTabGoesToFirstControlAfterTitle(page);
  });

  test("a página não encontrada, alcançada por dentro do catálogo, recebe o foco no título", async ({
    page,
  }) => {
    await open(page, STORE);
    await page.evaluate(() => {
      history.pushState({}, "", "/loja-horizonte/p/nao-existe");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await expectTitleFocused(page, "Página não encontrada");
  });

  for (const [name, url] of [
    ["a loja", STORE],
    ["a segunda página da loja", `${PAGINATED}?after=${SECOND_PAGE_CURSOR}`],
  ] as const) {
    test(`abrir o endereço direto não move o foco: ${name}`, async ({
      page,
    }) => {
      await open(page, url);
      await expect(page.locator("body")).toBeFocused();
      await page.keyboard.press("Tab");
      const firstOfThePage = await page.evaluate(() => {
        const first = document.querySelector(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        return first !== null && first === document.activeElement;
      });
      expect(firstOfThePage).toBe(true);
    });
  }

  test("o título com foco não ganha contorno e o link segue com o dele", async ({
    page,
  }) => {
    await open(page, STORE);
    await follow(page, "Camiseta básica");
    await expectTitleFocused(page, "Camiseta básica");
    await expect(page.locator(TITLE)).toHaveCSS("outline-style", "none");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus-visible")).toHaveCSS(
      "outline-style",
      "solid"
    );
  });

  test("Voltar do navegador devolve a rolagem da loja", async ({ page }) => {
    await open(page, STORE);
    const last = page.locator(".card").last();
    await last.scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    const before = await page.evaluate(() => scrollY);
    await last.click();
    await expect(page.locator(TITLE)).not.toHaveText("Loja Horizonte");
    await page.goBack();
    await expect(page).toHaveURL(STORE);
    await expect
      .poll(() => page.evaluate(() => scrollY))
      .toBeGreaterThanOrEqual(before - 2);
  });
});
