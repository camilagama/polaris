/// <reference lib="dom" />
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { activateByKeyboard, expectFocusRing } from "./focus-ring";
import { setBrowserFont } from "./sale-item-geometry";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * "Dar entrada no estoque" under an item asked for above the balance: its text starts in the column of the name and of
 * the balance line, with and without the thumbnail, beside "Trocar" and in the grid of the narrow window. On the real
 * route with the API answered here.
 */
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "`Page.setFontSizes` is a Chrome DevTools command"
);

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const PRODUCT = "Calça jeans reta";
const NAME = `${PRODUCT} · 42`;
const OPTION = /Calça jeans reta/;
const ENTRY_LINK = `Dar entrada no estoque de ${NAME}`;
const NARROW_BELOW_REM = 17.5;
/** `h-ctl-sm` below 760 px, where the touch heights apply. */
const TOUCH_HEIGHT_SM = 32;
const TOUCH_TARGET = 44;

const ENTRY = {
  coverAssetId: null,
  isDefaultVariant: false,
  listPrice: "129.90",
  movingAverageCost: "62.400000",
  productId: "0199c2d0-0000-7000-8000-000000000021",
  productName: PRODUCT,
  productStatus: "active",
  quantity: 3,
  sku: "CAL-42",
  updatedAt: NOW.toISOString(),
  values: [{ optionName: "size", optionValueName: "42" }],
  variantId: "0199c2d0-0000-7000-8000-000000000041",
  version: 1,
};

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

interface Screen {
  font: number;
  thumbs: boolean;
  width: number;
}

async function openShortItem(
  page: Page,
  { font, thumbs, width }: Screen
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
  await page.getByLabel("Produto ou variante").fill("calca");
  await page.getByRole("option", { name: OPTION }).click();
  const item = page.getByRole("group", { exact: true, name: "Item 1" });
  await expect(item.locator("[data-thumbnail]")).toHaveCount(thumbs ? 1 : 0);
  await item.getByLabel("Quantidade").fill("5");
  await expect(item.getByText("Acima do saldo (3)")).toBeVisible();
  await expect(item.getByRole("link", { name: ENTRY_LINK })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return item;
}

function lineLeftEdges(node: Locator) {
  return node.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    range.selectNodeContents(walker.nextNode() as Text);
    return [...range.getClientRects()]
      .filter((rect) => rect.width > 1)
      .map((rect) => rect.left);
  });
}

async function measure(item: Locator) {
  const link = item.getByRole("link", { name: ENTRY_LINK });
  const [name, balance, entry] = await Promise.all([
    lineLeftEdges(item.getByText(NAME, { exact: true })),
    lineLeftEdges(item.getByText("Saldo 3")),
    lineLeftEdges(link),
  ]);
  const [box, support, warning, itemBox] = await Promise.all([
    link.boundingBox(),
    item
      .getByRole("status")
      .filter({ hasText: "Saldo 3" })
      .locator("..")
      .boundingBox(),
    item
      .getByRole("status")
      .filter({ hasText: "Acima do saldo" })
      .boundingBox(),
    item.boundingBox(),
  ]);
  if (!(box && support && warning && itemBox)) {
    throw new Error("an element of the item is not drawn");
  }
  return {
    balance: balance[0] as number,
    box,
    entry,
    item: itemBox,
    link,
    name: name[0] as number,
    support,
    warning,
  };
}

function expectOneColumn({
  balance,
  entry,
  name,
}: Awaited<ReturnType<typeof measure>>) {
  expect(entry.length).toBeGreaterThan(0);
  expect(Math.abs(balance - name), "saldo × nome").toBeLessThanOrEqual(0.5);
  for (const left of entry) {
    expect(Math.abs(left - balance), "link × saldo").toBeLessThanOrEqual(0.5);
  }
}

const SCREENS = [
  { font: 16, width: 360 },
  { font: 16, width: 1280 },
  // beside "Trocar" with a large font, where the thumbnail keeps its 32 px and the gaps grow
  { font: 20, width: 360 },
  // the grid of the narrow window
  { font: 20, width: 320 },
] as const;

for (const thumbs of [false, true]) {
  const label = thumbs ? "com miniatura" : "sem miniatura";

  for (const { font, width } of SCREENS) {
    test(`a ${width} px com letra de ${font} px, ${label}: o link começa na coluna do nome e do saldo, inteiro e sem rolagem de lado`, async ({
      page,
    }) => {
      const item = await openShortItem(page, { font, thumbs, width });
      const measured = await measure(item);
      expectOneColumn(measured);
      const { box, item: itemBox, link } = measured;
      expect(box.x).toBeGreaterThanOrEqual(itemBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(
        itemBox.x + itemBox.width + 0.5
      );
      // the touch area is a pseudo-element larger than the box, so the scroll sizes do not tell whether the label is cut
      expect(
        await link.evaluate((node) => {
          const own = node.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(node.firstChild as Text);
          return [...range.getClientRects()].every(
            (line) =>
              line.left >= own.left &&
              line.right <= own.right + 0.5 &&
              line.top >= own.top - 0.5 &&
              line.bottom <= own.bottom + 0.5
          );
        })
      ).toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBe(width);
    });
  }

  test(`${label}: o link mantém a altura, a distância da linha do saldo e do aviso, e o contorno do foco inteiro`, async ({
    page,
  }) => {
    const item = await openShortItem(page, { font: 16, thumbs, width: 360 });
    const { box, link, support, warning } = await measure(item);
    expect(box.height).toBeCloseTo(TOUCH_HEIGHT_SM, 0);
    expect(box.y - (support.y + support.height)).toBeCloseTo(4, 0);
    expect(warning.y - (box.y + box.height)).toBeCloseTo(12, 0);
    await link.evaluate((node) =>
      node.addEventListener("click", (event) => event.preventDefault())
    );
    await activateByKeyboard(page, link);
    await expectFocusRing(link);
    const cut = await link.evaluate((node) => {
      const style = getComputedStyle(node);
      const reach =
        Number.parseFloat(style.outlineWidth) +
        Number.parseFloat(style.outlineOffset);
      const own = node.getBoundingClientRect();
      const found: string[] = [];
      for (
        let parent = node.parentElement;
        parent;
        parent = parent.parentElement
      ) {
        const { overflowX } = getComputedStyle(parent);
        const around = parent.getBoundingClientRect();
        if (
          overflowX !== "visible" &&
          (own.left - reach < around.left || own.right + reach > around.right)
        ) {
          found.push(parent.tagName);
        }
      }
      if (own.left - reach < 0 || own.right + reach > window.innerWidth) {
        found.push("janela");
      }
      return found;
    });
    expect(cut).toEqual([]);
  });
}

test("na grade, com miniatura, o rótulo só quebra quando não cabe até a borda do bloco", async ({
  page,
}) => {
  const item = await openShortItem(page, {
    font: 20,
    thumbs: true,
    width: 344,
  });
  const measured = await measure(item);
  expectOneColumn(measured);
  expect(measured.entry).toHaveLength(1);
});

test.describe(`com o dedo, abaixo de ${NARROW_BELOW_REM} rem`, () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const thumbs of [false, true]) {
    const label = thumbs ? "com miniatura" : "sem miniatura";

    test(`${label}: o link fica sob a linha do saldo, na coluna do nome, com a área de toque`, async ({
      page,
    }) => {
      expect(320 / 20).toBeLessThan(NARROW_BELOW_REM);
      const item = await openShortItem(page, { font: 20, thumbs, width: 320 });
      const measured = await measure(item);
      expectOneColumn(measured);
      expect(measured.box.y).toBeGreaterThanOrEqual(
        measured.support.y + measured.support.height
      );
      expect(
        await measured.link.evaluate((node, size) => {
          node.scrollIntoView({ block: "center" });
          const { height, left, top, width } = node.getBoundingClientRect();
          const x = left + width / 2;
          const y = top + height / 2;
          return [-1, 1].every((side) =>
            node.contains(
              document.elementFromPoint(x, y + side * (size / 2 - 1))
            )
          );
        }, TOUCH_TARGET)
      ).toBe(true);
    });
  }
});
