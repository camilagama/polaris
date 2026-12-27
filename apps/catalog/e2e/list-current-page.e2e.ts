/// <reference lib="dom" />
import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * A screen reader says "página atual" for a link with aria-current. No link of the catalog leads to the page on
 * screen, also while the next one loads and the address is already the new one. `data-status` is the router
 * saying it takes the link as active: the sign that the link was drawn with the address that would mark it.
 */
const STORE = "http://127.0.0.1:5176/paginada";
const SECOND_PAGE = /\/paginada\?after=/;
const PRODUCT_URL = /\/paginada\/p\/[0-9a-f-]{36}$/;

/** React has taken the page over: before that a click loads a new document. */
const hydrated = (page: Page) =>
  page.waitForFunction(() =>
    Object.keys(document.querySelector("main a") ?? {}).some((key) =>
      key.startsWith("__reactProps")
    )
  );

/** Clicks the link and leaves its page loading; returns what ends the load. */
async function followAndHold(page: Page, link: Locator) {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/_serverFn/**", async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest("**/_serverFn/**");
  await link.click();
  await asked;
  return release;
}

test.describe("nenhum link se anuncia como página atual", () => {
  test("botão da loja no produto aberto direto, parado e enquanto a lista carrega", async ({
    context,
    page,
  }) => {
    await page.goto(STORE);
    await hydrated(page);
    await page.locator(".card").first().click();
    await expect(page).toHaveURL(PRODUCT_URL);

    // a new tab, as a link received in a message opens: nothing in its history entry
    const direct = await context.newPage();
    await direct.goto(page.url());
    await hydrated(direct);
    const button = direct.locator(".crumbs a");
    await expect(button).toHaveAttribute("data-status", "active");
    await expect(button).not.toHaveAttribute("aria-current");

    const release = await followAndHold(direct, button);

    await expect(direct).toHaveURL(STORE);
    await expect(button).toBeVisible();
    await expect(button).not.toHaveAttribute("aria-current");
    release();
    await expect(button).toBeHidden();
  });

  test("Próxima página, enquanto a página seguinte carrega", async ({
    page,
  }) => {
    await page.goto(STORE);
    await hydrated(page);
    const next = page.getByRole("link", { name: "Próxima página" });
    await expect(next).not.toHaveAttribute("aria-current");

    const release = await followAndHold(page, next);

    await expect(page).toHaveURL(SECOND_PAGE);
    await expect(next).toHaveAttribute("data-status", "active");
    await expect(next).not.toHaveAttribute("aria-current");
    release();
    await expect(
      page.getByRole("link", { name: "Voltar ao início" })
    ).toBeVisible();
  });

  test("Voltar ao início, parado na segunda página e enquanto a primeira carrega", async ({
    page,
  }) => {
    await page.goto(STORE);
    await hydrated(page);
    await page.getByRole("link", { name: "Próxima página" }).click();
    const back = page.getByRole("link", { name: "Voltar ao início" });
    await expect(back).toHaveAttribute("data-status", "active");
    await expect(back).not.toHaveAttribute("aria-current");

    // a reload empties the router's cache, so the first page has to be fetched again
    await page.reload();
    await hydrated(page);
    const release = await followAndHold(page, back);

    await expect(page).toHaveURL(STORE);
    await expect(back).toHaveAttribute("data-status", "active");
    await expect(back).not.toHaveAttribute("aria-current");
    release();
    await expect(back).toBeHidden();
  });
});
