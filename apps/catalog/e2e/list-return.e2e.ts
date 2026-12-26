/// <reference lib="dom" />
import { expect, type Page, test } from "@playwright/test";
import { SECOND_PAGE_CURSOR } from "./fixtures/public-catalog-reader";

/**
 * The store button of the product page takes the visitor back to the page of the list they left. The product
 * keeps one address for everybody, so the page of the list is remembered by the browser alone.
 */
const STORE = "http://127.0.0.1:5176/paginada";
const SECOND_PAGE = `${STORE}?after=${SECOND_PAGE_CURSOR}`;
const PRODUCT_URL = /\/paginada\/p\/[0-9a-f-]{36}$/;

/**
 * React has taken the page over: a click before that loads a new document, which has nothing in its history
 * entry. The `$_TSR` global goes away before React renders, so the sign is React's own mark on a link.
 */
const hydrated = (page: Page) =>
  page.waitForFunction(() =>
    Object.keys(document.querySelector("main a") ?? {}).some((key) =>
      key.startsWith("__reactProps")
    )
  );

async function open(page: Page, url: string) {
  await page.goto(url);
  await hydrated(page);
}

const names = (page: Page) => page.locator(".card-name").allTextContents();
const storeButton = (page: Page) => page.locator(".crumbs a");
const title = (page: Page) => page.locator("main h1");

/** Opens the first product on screen and returns its name. */
async function openFirstProduct(page: Page): Promise<string> {
  const card = page.locator(".card").first();
  const name = (await card.locator(".card-name").textContent()) ?? "";
  await card.click();
  await expect(title(page)).toHaveText(name);
  await expect(page).toHaveURL(PRODUCT_URL);
  return name;
}

const shared = async (page: Page) => ({
  canonical: await page.locator('link[rel="canonical"]').getAttribute("href"),
  question: await page.locator(".ask a").getAttribute("href"),
});

test.describe("o botão da loja volta à página da lista de onde o visitante saiu", () => {
  test("da segunda página volta à segunda página", async ({ page }) => {
    await open(page, STORE);
    await page.getByRole("link", { name: "Próxima página" }).click();
    await expect(page).toHaveURL(SECOND_PAGE);
    await expect(
      page.getByRole("link", { name: "Voltar ao início" })
    ).toBeVisible();
    const secondPage = await names(page);

    await openFirstProduct(page);
    await storeButton(page).click();

    await expect(page).toHaveURL(SECOND_PAGE);
    await expect(page.locator(".card-name")).toHaveText(secondPage);
  });

  test("a página da lista continua lembrada depois de recarregar o produto", async ({
    page,
  }) => {
    await open(page, SECOND_PAGE);
    await openFirstProduct(page);
    await page.reload();
    await hydrated(page);

    await expect(storeButton(page)).toHaveAttribute(
      "href",
      `/paginada?after=${SECOND_PAGE_CURSOR}`
    );
    await storeButton(page).click();

    await expect(page).toHaveURL(SECOND_PAGE);
  });

  test("por link direto vai à primeira página, com o mesmo endereço, canônico e pergunta de quem veio da lista", async ({
    context,
    page,
  }) => {
    await open(page, SECOND_PAGE);
    await openFirstProduct(page);
    const productUrl = page.url();
    await expect(storeButton(page)).toHaveAttribute(
      "href",
      `/paginada?after=${SECOND_PAGE_CURSOR}`
    );
    const fromTheList = await shared(page);

    // a new tab, as a link received in a message opens: the same address in this tab would be a reload
    const direct = await context.newPage();
    await open(direct, productUrl);

    await expect(storeButton(direct)).toHaveAttribute("href", "/paginada");
    expect(await shared(direct)).toEqual(fromTheList);
    expect(fromTheList.canonical).toBe(productUrl);
    expect(
      new URL(fromTheList.question ?? "").searchParams.get("text")
    ).toContain(productUrl);
    await storeButton(direct).click();
    await expect(direct).toHaveURL(STORE);
  });

  test("valor estranho no histórico cai na primeira página, sem erro", async ({
    page,
  }) => {
    await open(page, SECOND_PAGE);
    await openFirstProduct(page);
    await expect(storeButton(page)).toHaveAttribute(
      "href",
      `/paginada?after=${SECOND_PAGE_CURSOR}`
    );

    // the router follows replaceState, so the button has to change from the cursor to the first page
    await page.evaluate(() => {
      history.replaceState(
        { ...history.state, listAfter: "//outro.example/loja" },
        ""
      );
    });

    await expect(storeButton(page)).toHaveAttribute("href", "/paginada");
    await storeButton(page).click();
    await expect(page).toHaveURL(STORE);
    await expect(title(page)).toHaveText("Loja Paginada");
  });

  test("enquanto a lista carrega, o botão ainda aponta para a mesma página", async ({
    page,
  }) => {
    await open(page, SECOND_PAGE);
    await openFirstProduct(page);
    // a reload empties the router's cache, so the list has to be fetched again
    await page.reload();
    await hydrated(page);
    const button = storeButton(page);
    const href = `/paginada?after=${SECOND_PAGE_CURSOR}`;
    await expect(button).toHaveAttribute("href", href);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/_serverFn/**", async (route) => {
      await held;
      await route.continue();
    });

    const asked = page.waitForRequest("**/_serverFn/**");
    await button.click();
    await asked;

    await expect(page).toHaveURL(SECOND_PAGE);
    await expect(title(page)).not.toHaveText("Loja Paginada");
    await expect(button).toHaveAttribute("href", href);
    release();
    await expect(title(page)).toHaveText("Loja Paginada");
  });
});

test.describe("sem JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("o botão da loja leva à primeira página, como antes", async ({
    page,
  }) => {
    await page.goto(SECOND_PAGE);
    await openFirstProduct(page);

    await storeButton(page).click();

    await expect(page).toHaveURL(STORE);
  });
});
