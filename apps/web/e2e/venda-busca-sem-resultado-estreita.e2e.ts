/// <reference lib="dom" />
import { expect, test } from "@playwright/test";
import { WORKER_MARK } from "./worker-mark";

/**
 * A search of the sale with no result at 320 px with the keyboard of the phone open (a short window): the phrase
 * carries a long word typed with no space, and it and "Cadastrar produto" stay inside the window, with nothing to
 * scroll sideways, and the button is reached by Tab and followed by Enter. The real route, the API answered here.
 */
const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const LONG_WORD = "abcdefghij".repeat(6);
const NEW_PRODUCT_URL = /\/products\?novo=1$/;
const WINDOW = { height: 340, width: 320 };

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

test("a busca sem resultado cabe em 320x340 com uma palavra longa e leva ao cadastro pelo teclado", async ({
  page,
}) => {
  await page.setViewportSize(WINDOW);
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
    switch (procedure) {
      case "organization/listMine":
        return route.fulfill(rpc({ organizations: [ORGANIZATION] }));
      case "category/list":
        return route.fulfill(rpc({ categories: [] }));
      case "product/list":
        return route.fulfill(rpc({ products: [] }));
      case "inventory/listBalances":
        return route.fulfill(
          rpc({ entries: [], more: false, nextCursor: null })
        );
      case "paymentProfile/list":
        return route.fulfill(rpc({ profiles: [] }));
      default:
        return route.abort("internetdisconnected");
    }
  });
  await page.goto("/sales");

  const search = page.getByLabel("Produto ou variante");
  await search.fill(LONG_WORD);
  const phrase = page.getByText(`Nenhuma variante com “${LONG_WORD}”.`);
  const button = page.getByRole("link", { name: "Cadastrar produto" });
  await expect(phrase).toBeInViewport({ ratio: 1 });
  await expect(button).toBeInViewport({ ratio: 1 });

  // the list scrolls on its own, so a word that widens it does not widen the page: both are measured
  const overflow = await phrase.evaluate((element) => {
    const list = element.closest('[data-slot="combobox-content"]');
    return {
      list: list ? list.scrollWidth - list.clientWidth : null,
      page:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    };
  });
  expect(overflow).toEqual({ list: 0, page: 0 });

  await search.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(NEW_PRODUCT_URL);
});
