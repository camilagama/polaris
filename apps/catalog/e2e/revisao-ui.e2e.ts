/// <reference lib="dom" />
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  PRODUCT_WITH_LONG_TEXT,
  PRODUCT_WITH_ONE_PHOTO,
  PRODUCT_WITH_PHOTOS,
  PRODUCT_WITHOUT_PHOTO,
  PRODUCT_WITHOUT_VARIATION,
} from "./fixtures/public-catalog-reader";
import { servePhotos } from "./photos";

/**
 * What the UI review changed in the public catalog, measured in the browser at 360 and 1280 px, on the Worker built
 * over fixture stores: the centered column and the grid that fills the row, the cards of one height, the photo that
 * grows under a mouse, the primary button at the foot of a phone, the two columns of the product page, the count of
 * the photo strip, the way back to the first page and the way out of the error page.
 */
const FIXTURE = "http://127.0.0.1:5176";
const STORE = `${FIXTURE}/loja-horizonte`;
const PRODUCT = `${STORE}/p/${PRODUCT_WITH_PHOTOS}`;
const SECOND_PAGE = /\?after=/;
const RE_WHATSAPP = /WhatsApp/;
const RE_VER_NO_INSTAGRAM = /Ver no Instagram/;
const RE_PERGUNTAR_NO_WHATSAPP = /Perguntar no WhatsApp/;
const RE_PX = /px$/;
const SCALED = /^matrix\(1\.02, 0, 0, 1\.02, 0, 0\)$/;
const SIZES = {
  desktop: { height: 800, width: 1280 },
  phone: { height: 740, width: 360 },
} as const;

async function open(page: Page, url: string) {
  await servePhotos(page);
  await page.goto(url);
  await page.waitForFunction(() => !("$_TSR" in self));
  await expect(page.locator("main.page h1")).toBeVisible();
}

const centerOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error("no box");
  }
  return box.x + box.width / 2;
};

/** How many distinct left edges the cards of the first row have: the columns of the grid. */
async function columnsOfGrid(page: Page) {
  return await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".grid .card")];
    const top = cards[0]?.getBoundingClientRect().top ?? 0;
    return new Set(
      cards
        .filter((card) => Math.abs(card.getBoundingClientRect().top - top) < 2)
        .map((card) => Math.round(card.getBoundingClientRect().left))
    ).size;
  });
}

test.describe("a 1280 px", () => {
  // a mouse, in both projects: the card under it is what these tests measure
  test.use({ hasTouch: false, isMobile: false, viewport: SIZES.desktop });

  test("a loja de um produto só fica no meio da página, com o topo centrado (CFG-59)", async ({
    page,
  }) => {
    await open(page, `${FIXTURE}/pouco`);
    const middle = SIZES.desktop.width / 2;
    expect(
      Math.abs((await centerOf(page.locator(".grid .card"))) - middle)
    ).toBeLessThan(2);
    expect(
      Math.abs((await centerOf(page.locator(".store-header h1"))) - middle)
    ).toBeLessThan(2);
    await expect(page.locator(".store-header")).toHaveCSS(
      "text-align",
      "center"
    );
    // the card does not stretch to the width of the page
    const card = await page.locator(".grid .card").boundingBox();
    expect(card?.width).toBeLessThanOrEqual(241);
  });

  test("a grade enche a linha com 4 cartões, e o cartão de dois nomes tem a altura dos vizinhos (CFG-59, CFG-47)", async ({
    page,
  }) => {
    await open(page, STORE);
    expect(await columnsOfGrid(page)).toBe(4);
    const heights = await page.evaluate(() => {
      const cards = [...document.querySelectorAll(".grid .card")];
      const top = cards[0]?.getBoundingClientRect().top ?? 0;
      return cards
        .filter((card) => Math.abs(card.getBoundingClientRect().top - top) < 2)
        .map((card) => Math.round(card.getBoundingClientRect().height));
    });
    expect(new Set(heights).size).toBe(1);
  });

  test("a descrição da loja está no tamanho do corpo, com no máximo 60 caracteres de linha (CFG-49)", async ({
    page,
  }) => {
    await open(page, STORE);
    const description = page.locator(".store-header p").first();
    await expect(description).toHaveCSS("font-size", "15px");
    await expect(description).toHaveCSS("max-width", RE_PX);
  });

  test("com o mouse, a foto do cartão cresce 2% em 140 ms dentro da própria caixa (CFG-50)", async ({
    page,
  }) => {
    await open(page, STORE);
    const image = page.locator(".grid .card-image").first();
    await expect(image).toHaveCSS("transform", "none");
    await page.locator(".grid .card").first().hover();
    await expect(image).toHaveCSS("transform", SCALED);
    await expect(image).toHaveCSS("transition-duration", "0.14s");
    // clipped by the box, so the card does not grow
    await expect(page.locator(".grid .card-media").first()).toHaveCSS(
      "overflow",
      "hidden"
    );
    await page.mouse.move(0, 0);
    await expect(image).toHaveCSS("transform", "none");
  });

  test("com prefers-reduced-motion a foto fica parada sob o mouse (CFG-50)", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, STORE);
    await page.locator(".grid .card").first().hover();
    await expect(page.locator(".grid .card-image").first()).toHaveCSS(
      "transform",
      "none"
    );
  });

  test("a página do produto tem duas colunas: fotos à esquerda, texto e botão à direita (CFG-45)", async ({
    page,
  }) => {
    await open(page, PRODUCT);
    const gallery = await page.locator(".gallery").boundingBox();
    const title = await page.locator(".product-info h1").boundingBox();
    const ask = page.locator(".ask .btn");
    const askBox = await ask.boundingBox();
    expect(gallery && title && askBox).toBeTruthy();
    if (!(gallery && title && askBox)) {
      return;
    }
    expect(gallery.x + gallery.width).toBeLessThanOrEqual(title.x);
    expect(askBox.x).toBeGreaterThanOrEqual(title.x - 1);
    // beside the photos, not under them
    expect(title.y).toBeLessThan(gallery.y + gallery.height);
    await expect(page.locator(".ask")).toHaveCSS("position", "static");
    await expect(page.locator(".gallery-count")).toBeHidden();
  });

  test("com uma foto só, a foto ocupa a coluna toda (CFG-45)", async ({
    page,
  }) => {
    await open(page, `${STORE}/p/${PRODUCT_WITH_ONE_PHOTO}`);
    const image = await page.locator(".gallery img").boundingBox();
    const gallery = await page.locator(".gallery").boundingBox();
    expect(image && gallery).toBeTruthy();
    if (image && gallery) {
      expect(Math.abs(image.width - gallery.width)).toBeLessThan(2);
    }
  });

  test("sem foto, um bloco neutro com a inicial ocupa a coluna da esquerda (CFG-60)", async ({
    page,
  }) => {
    await open(page, `${STORE}/p/${PRODUCT_WITHOUT_PHOTO}`);
    const empty = page.locator(".photo-empty");
    await expect(empty).toBeVisible();
    await expect(empty).toHaveText("B");
    await expect(empty).toHaveAttribute("aria-hidden", "true");
    const title = await page.locator(".product-info h1").boundingBox();
    const box = await empty.boundingBox();
    expect(box && title).toBeTruthy();
    if (box && title) {
      expect(box.x + box.width).toBeLessThanOrEqual(title.x);
    }
  });
});

test.describe("a 360 px", () => {
  test.use({ viewport: SIZES.phone });

  test("a grade tem 2 cartões por linha, e o produto único fica no meio (CFG-59)", async ({
    page,
  }) => {
    await open(page, STORE);
    expect(await columnsOfGrid(page)).toBe(2);
    await open(page, `${FIXTURE}/pouco`);
    expect(
      Math.abs((await centerOf(page.locator(".grid .card"))) - 180)
    ).toBeLessThan(2);
  });

  test("'Perguntar no WhatsApp' é o botão cheio da página, e o botão cabe à vista (CFG-42)", async ({
    page,
  }) => {
    await open(page, PRODUCT);
    const ask = page.locator(".ask");
    const button = ask.locator(".btn-primary");
    await expect(button).toHaveText(RE_PERGUNTAR_NO_WHATSAPP);
    await expect(ask).toHaveCSS("position", "sticky");
    await expect(button).toBeInViewport({ ratio: 1 });
    // full width of the phone, filled: not the outline of the other buttons
    const width = (await button.boundingBox())?.width ?? 0;
    expect(width).toBeGreaterThan(SIZES.phone.width - 40);
    const paint = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(await paint(button)).not.toBe(
      await paint(page.locator(".crumbs .btn"))
    );
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  });

  test("numa página alta o botão fica preso ao pé da tela enquanto o seu lugar está abaixo da dobra (CFG-42)", async ({
    page,
  }) => {
    // a name of 300 letters and a description of 280 push its place in the page far below the 740 px of the phone
    await open(page, `${FIXTURE}/nome-longo/p/${PRODUCT_WITH_LONG_TEXT}`);
    const ask = page.locator(".ask");
    const edge = async () => {
      const box = await ask.boundingBox();
      return (box?.y ?? Number.NaN) + (box?.height ?? Number.NaN);
    };
    const natural = await page.evaluate(
      () => document.documentElement.scrollHeight
    );
    expect(natural).toBeGreaterThan(SIZES.phone.height * 1.2);
    await expect(ask.locator(".btn-primary")).toBeInViewport({ ratio: 1 });
    expect(Math.abs((await edge()) - SIZES.phone.height)).toBeLessThan(1);
    await page.evaluate(() => window.scrollTo(0, 60));
    expect(Math.abs((await edge()) - SIZES.phone.height)).toBeLessThan(1);
    // at the end of the page it rests in its place, before the footer
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const foot = await page.locator("footer.foot").boundingBox();
    expect(await edge()).toBeLessThanOrEqual((foot?.y ?? 0) + 1);
  });

  test("no fim da página o botão volta ao seu lugar, antes do rodapé (CFG-42)", async ({
    page,
  }) => {
    await open(page, PRODUCT);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const ask = await page.locator(".ask").boundingBox();
    const foot = await page.locator("footer.foot").boundingBox();
    expect(ask && foot).toBeTruthy();
    if (ask && foot) {
      expect(ask.y + ask.height).toBeLessThanOrEqual(foot.y + 1);
    }
  });

  test("a faixa de fotos conta '1 de 3' e acompanha a rolagem (CFG-46)", async ({
    page,
  }) => {
    await open(page, PRODUCT);
    const count = page.locator(".gallery-count");
    await expect(count).toHaveText("1 de 3");
    await page.locator(".gallery").evaluate((strip) => {
      const second = strip.children[1] as HTMLElement;
      strip.scrollTo({ left: second.offsetLeft, behavior: "instant" });
    });
    await expect(count).toHaveText("2 de 3");
    await page.locator(".gallery").evaluate((strip) => {
      strip.scrollTo({ left: strip.scrollWidth, behavior: "instant" });
    });
    await expect(count).toHaveText("3 de 3");
    // for the eyes only: each photo already says "foto N de 3"
    await expect(count).toHaveAttribute("aria-hidden", "true");
  });

  test("com uma foto só não há contador (CFG-46)", async ({ page }) => {
    await open(page, `${STORE}/p/${PRODUCT_WITH_ONE_PHOTO}`);
    await expect(page.locator(".gallery-count")).toHaveCount(0);
  });

  test("o produto sem variação mostra só o preço, sem lista com 'Único' (CFG-48)", async ({
    page,
  }) => {
    await open(page, `${STORE}/p/${PRODUCT_WITH_ONE_PHOTO}`);
    await expect(page.locator(".variants")).toHaveCount(0);
    await expect(page.locator(".single-price")).toHaveText("R$139,90");
    await expect(page.locator("main")).not.toContainText("Único");
    // two variants keep the list
    await open(page, PRODUCT);
    await expect(page.locator(".variants li")).toHaveCount(4);
  });

  test("o produto sem foto e sem variação (CFG-48, CFG-60)", async ({
    page,
  }) => {
    await open(page, `${FIXTURE}/pouco/p/${PRODUCT_WITHOUT_VARIATION}`);
    await expect(page.locator(".photo-empty")).toHaveText("C");
    await expect(page.locator(".single-price")).toHaveText("R$49,90");
    await expect(page.locator(".variants")).toHaveCount(0);
    await expect(page.locator(".ask .btn-primary")).toBeInViewport();
  });

  test("sem WhatsApp, o Instagram da loja é o botão cheio (CFG-60)", async ({
    page,
  }) => {
    await open(page, `${FIXTURE}/so-instagram/p/${PRODUCT_WITH_PHOTOS}`);
    const button = page.locator(".ask .btn-primary");
    await expect(button).toHaveText(RE_VER_NO_INSTAGRAM);
    await expect(button).toHaveAttribute(
      "href",
      "https://www.instagram.com/polaris_teste_so_instagram/"
    );
    await expect(button).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("link", { name: RE_WHATSAPP })).toHaveCount(0);
  });

  test("Próxima página e Voltar ao início (CFG-44)", async ({ page }) => {
    await open(page, `${FIXTURE}/paginada`);
    await expect(
      page.getByRole("link", { name: "Voltar ao início" })
    ).toHaveCount(0);
    const firstNames = await page.locator(".card-name").allTextContents();
    expect(firstNames).toHaveLength(4);
    await page.getByRole("link", { name: "Próxima página" }).click();
    await expect(page).toHaveURL(SECOND_PAGE);
    await expect(
      page.getByRole("link", { name: "Voltar ao início" })
    ).toBeVisible();
    // the last page: only the way back
    await expect(
      page.getByRole("link", { name: "Próxima página" })
    ).toHaveCount(0);
    const secondNames = await page.locator(".card-name").allTextContents();
    expect(secondNames.length).toBeGreaterThan(0);
    for (const name of secondNames) {
      expect(firstNames).not.toContain(name);
    }
    await page.getByRole("link", { name: "Voltar ao início" }).click();
    await expect(page).not.toHaveURL(SECOND_PAGE);
    await expect(page.locator(".card-name")).toHaveText(firstNames);
  });

  test("o erro de leitura tem 'Tentar novamente', que pede o mesmo endereço de novo (CFG-43)", async ({
    page,
  }) => {
    await servePhotos(page);
    await page.goto(`${FIXTURE}/quebrada`);
    await expect(
      page.getByRole("heading", { name: "Catálogo indisponível" })
    ).toBeVisible();
    const retry = page.getByRole("link", { name: "Tentar novamente" });
    await expect(retry).toHaveAttribute("href", "/quebrada");
    // not a client navigation: the browser asks the Worker again
    const reload = page.waitForRequest(
      (request) =>
        request.url() === `${FIXTURE}/quebrada` &&
        request.resourceType() === "document"
    );
    await retry.click();
    await reload;
    await expect(
      page.getByRole("heading", { name: "Catálogo indisponível" })
    ).toBeVisible();
    // the footer is still there
    await expect(page.locator("footer.foot")).toContainText(
      "Catálogo feito com"
    );
  });

  test("o rodapé é só texto, sem ponto de cor (CFG-61)", async ({ page }) => {
    await open(page, STORE);
    await expect(page.locator("footer.foot")).toContainText(
      "Catálogo feito com Polaris"
    );
    await expect(page.locator("footer.foot .dot")).toHaveCount(0);
    const children = await page
      .locator("footer.foot")
      .evaluate((foot) => foot.children.length);
    expect(children).toBe(1);
  });

  test("a página não rola de lado em nenhuma das páginas novas", async ({
    page,
  }) => {
    for (const url of [
      `${FIXTURE}/pouco`,
      `${FIXTURE}/paginada`,
      `${FIXTURE}/pouco/p/${PRODUCT_WITHOUT_VARIATION}`,
      `${FIXTURE}/so-instagram/p/${PRODUCT_WITH_PHOTOS}`,
      PRODUCT,
    ]) {
      // biome-ignore lint/performance/noAwaitInLoops: one page at a time, for a readable failure
      await open(page, url);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        ),
        url
      ).toBe(true);
    }
  });
});

test.describe("a 360 px com o dedo", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: SIZES.phone });

  test("o cartão não ganha escala no toque: sem ponteiro que passa por cima não há movimento (CFG-50)", async ({
    page,
  }) => {
    await open(page, STORE);
    expect(
      await page.evaluate(() => matchMedia("(hover: hover)").matches)
    ).toBe(false);
    await expect(page.locator(".grid .card-image").first()).toHaveCSS(
      "transform",
      "none"
    );
  });
});
