/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { setBrowserFont } from "./sale-item-geometry";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The name of the item of the sale on a narrow window with a large browser font: below 17.5 rem of window "Trocar"
 * goes to the line under the name, its text starting where the name starts, so the name keeps the width and no word
 * of it breaks in the middle. On the real route with the API answered here, with and without the thumbnail.
 */
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "`Page.setFontSizes` is a Chrome DevTools command"
);
test.use({ hasTouch: true, isMobile: true });

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const PRODUCT = "Relógio de pulso analógico com pulseira de couro";
const NAME = `${PRODUCT} · Marrom`;
const OPTION = /Relógio de pulso analógico/;
const TOUCH_TARGET = 44;
const NARROW_BELOW_REM = 17.5;

const ENTRY = {
  coverAssetId: null,
  isDefaultVariant: false,
  listPrice: "1249.00",
  movingAverageCost: "22.500000",
  productId: "0199c2d0-0000-7000-8000-000000000021",
  productName: PRODUCT,
  productStatus: "active",
  quantity: 7,
  sku: "REL-COU-MR",
  updatedAt: NOW.toISOString(),
  values: [{ optionName: "color", optionValueName: "Marrom" }],
  variantId: "0199c2d0-0000-7000-8000-000000000041",
  version: 1,
};

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

async function openItem(
  page: Page,
  { font, thumbs, width }: { font: number; thumbs: boolean; width: number }
): Promise<Locator> {
  await page.setViewportSize({ height: 740, width });
  await setBrowserFont(page, font);
  await page.clock.setFixedTime(NOW);
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  await page.route("**/rpc/**", (route) => {
    switch (new URL(route.request().url()).pathname.replace("/rpc/", "")) {
      case "organization/listMine":
        return route.fulfill(
          rpc({
            billingSelfService: false,
            mediaThumbs: thumbs,
            organizations: [ORGANIZATION],
          })
        );
      case "inventory/listBalances":
        return route.fulfill(rpc({ entries: [ENTRY], nextCursor: null }));
      case "paymentProfile/list":
        return route.fulfill(rpc({ profiles: [] }));
      default:
        return route.abort("internetdisconnected");
    }
  });
  await page.goto("/sales");
  expect(
    await page.evaluate(
      () => getComputedStyle(document.documentElement).fontSize
    )
  ).toBe(`${font}px`);
  await page.getByLabel("Produto ou variante").fill("relogio");
  await page.getByRole("option", { name: OPTION }).click();
  const item = page.getByRole("group", { exact: true, name: "Item 1" });
  await expect(item.getByText("Saldo 7")).toBeVisible();
  await expect(item.locator("[data-thumbnail]")).toHaveCount(thumbs ? 1 : 0);
  // a second line draws the trash of the first, which takes width from the name as in a real sale
  await page.getByRole("button", { name: "Adicionar item" }).click();
  await expect(
    item.getByRole("button", { name: `Remover ${NAME}` })
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return item;
}

/** The words of the name drawn on more than one line, and where the name and the text "Trocar" are. */
async function measure(item: Locator) {
  const name = item.getByText(NAME, { exact: true });
  const change = item.getByRole("button", {
    name: `Trocar variante de ${NAME}`,
  });
  const words = await name.evaluate((node) => {
    const text = node.firstChild as Text;
    const range = document.createRange();
    const found = [...text.data.matchAll(/\S+/g)].map((word) => {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      const tops = [...range.getClientRects()].map((rect) =>
        Math.round(rect.top)
      );
      return { lines: new Set(tops).size, word: word[0] };
    });
    return {
      broken: found.filter((each) => each.lines > 1).map((each) => each.word),
      count: found.length,
    };
  });
  const nameBox = await name.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const { bottom, left, top } = range.getBoundingClientRect();
    return { bottom, left, top };
  });
  const changeText = await change.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node.firstChild as Text);
    const { left, top } = range.getBoundingClientRect();
    return { left, top };
  });
  return { change, changeText, nameBox, words };
}

/** Whether a finger 1 px inside each end of a 44 px tall area around the centre of the control still lands on it. */
function reachesTouchTarget(control: Locator, height: number) {
  return control.evaluate((node, size) => {
    node.scrollIntoView({ block: "center" });
    const { height: own, left, top, width } = node.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + own / 2;
    return [-1, 1].every((side) =>
      node.contains(document.elementFromPoint(x, y + side * (size / 2 - 1)))
    );
  }, height);
}

const NARROW = [
  { font: 20, width: 320 },
  { font: 24, width: 320 },
  { font: 24, width: 360 },
  // 17.4 rem, just below the cut
  { font: 20, width: 348 },
] as const;
const WIDE = [
  { font: 16, width: 320 },
  { font: 16, width: 360 },
  { font: 20, width: 360 },
  // 17.5 rem, the cut itself
  { font: 20, width: 350 },
] as const;

for (const thumbs of [false, true]) {
  const label = thumbs ? "com miniatura" : "sem miniatura";

  for (const { font, width } of NARROW) {
    test(`a ${width} px com letra de ${font} px, ${label}: nenhuma palavra do nome parte e "Trocar" fica embaixo, no x do nome`, async ({
      page,
    }) => {
      expect(width / font).toBeLessThan(NARROW_BELOW_REM);
      const item = await openItem(page, { font, thumbs, width });
      const { change, changeText, nameBox, words } = await measure(item);
      expect(words.count).toBe(NAME.split(" ").length);
      expect(words.broken).toEqual([]);
      const trash = await item
        .getByRole("button", { name: `Remover ${NAME}` })
        .boundingBox();
      expect(trash?.x ?? 0).toBeGreaterThan(nameBox.left);
      expect(trash?.y ?? 0).toBeLessThan(changeText.top);
      expect(changeText.top).toBeGreaterThanOrEqual(nameBox.bottom);
      expect(Math.abs(changeText.left - nameBox.left)).toBeLessThanOrEqual(1);
      const support = await item.getByRole("status").boundingBox();
      expect(Math.abs((support?.x ?? 0) - nameBox.left)).toBeLessThanOrEqual(1);
      expect(support?.y ?? 0).toBeGreaterThan(changeText.top);
      expect(await reachesTouchTarget(change, TOUCH_TARGET)).toBe(true);
      // at 24 px the 320 px page already scrolls sideways because of the total in Resumo, outside this component
      if (width === 320 && font === 20) {
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth)
        ).toBe(width);
      }
    });
  }

  for (const { font, width } of WIDE) {
    test(`a ${width} px com letra de ${font} px, ${label}: "Trocar" segue ao lado do nome`, async ({
      page,
    }) => {
      expect(width / font).toBeGreaterThanOrEqual(NARROW_BELOW_REM);
      const item = await openItem(page, { font, thumbs, width });
      const { changeText, nameBox } = await measure(item);
      expect(changeText.top).toBeLessThan(nameBox.bottom);
      expect(changeText.left).toBeGreaterThan(nameBox.left);
    });
  }
}
