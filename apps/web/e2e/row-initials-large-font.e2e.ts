/// <reference lib="dom" />
import type { Page, Route } from "@playwright/test";
import { expect } from "@playwright/test";
import {
  expectReflowFont,
  openReflowViewport,
  reflowTest,
  skipOutsideChromium,
} from "./reflow";
import { serveHealth, WORKER_MARK } from "./worker-mark";

/**
 * The circle of initials in Clientes and Produtos against the width of the window in `rem` (`Page.setFontSizes`):
 * under 17.5 rem it leaves, so no name breaks inside a word, the phone stays on one line and the note under the row
 * starts where the name does; from 17.5 rem it is there. The skeleton follows the row, except where a product photo,
 * which stays at every width, leads it.
 */
skipOutsideChromium();

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const NOW = new Date("2026-10-14T12:00:00-03:00");
const STAMP = NOW.toISOString();
const id = (n: number) => `0199c2d0-0000-7000-8000-0000000000${n}`;

const customer = (
  n: number,
  name: string,
  phone: string,
  email: string | null
) => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: STAMP,
  email,
  id: id(60 + n),
  name,
  notes: null,
  organizationId: ORGANIZATION.id,
  phone,
  status: "active",
  updatedAt: STAMP,
  version: 1,
});

const CUSTOMERS = [
  customer(
    1,
    "Cecília de Albuquerque Montenegro Vasconcelos",
    "11900000001",
    "cecilia.montenegro.vasconcelos@exemplo.invalid"
  ),
  customer(2, "Ana Lima", "11900000002", null),
];
// one word wider than the column beside the circle at 320 px with a 20 px font, narrower than the column without it;
// at 24 px it is wider than the row has, circle or not
const LONG_WORD = customer(
  3,
  "Nicolas Wolfeschlegelstein",
  "11900000003",
  null
);
const PRODUCT = {
  archivedAt: null,
  categoryId: null,
  coverAssetId: null,
  createdAt: STAMP,
  deletedAt: null,
  description: null,
  id: id(21),
  name: "Fone de ouvido sem fio com estojo carregador",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
  variants: [{ listPrice: "189.90", sku: null, values: [] }],
  version: 1,
};

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const SCREENS = {
  customers: {
    list: "customer/list",
    path: "/customers",
    row: "[data-customer-id]",
    rows: CUSTOMERS.length,
  },
  products: {
    list: "product/list",
    path: "/products",
    row: "li[data-product-id]",
    rows: 1,
  },
} as const;

type Screen = (typeof SCREENS)[keyof typeof SCREENS];

/**
 * The signed-in screen with the API answered here. An archive is never answered, so the row keeps the note
 * "Arquivando…" under it; with `holdList` the list itself waits for `release`, and the skeleton stays.
 */
async function openScreen(
  page: Page,
  screen: Screen,
  {
    font,
    holdList = false,
    customers = CUSTOMERS,
    thumbs = false,
    width,
  }: {
    customers?: typeof CUSTOMERS;
    font: number;
    holdList?: boolean;
    thumbs?: boolean;
    width: number;
  }
) {
  const held: Route[] = [];
  await openReflowViewport(page, { fontPixels: font, width });
  await serveHealth(page);
  await page.route("**/api/auth/get-session", (route) =>
    route.fulfill({
      body: JSON.stringify({ session: { id: "s" }, user: { id: "u" } }),
      contentType: "application/json",
      headers: { ...WORKER_MARK },
    })
  );
  const answers: Record<string, unknown> = {
    "category/list": { categories: [] },
    "customer/list": { customers },
    "organization/listMine": {
      mediaThumbs: thumbs,
      organizations: [ORGANIZATION],
    },
    "product/list": { products: [PRODUCT] },
  };
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure.endsWith("/archive")) {
      return;
    }
    if (holdList && procedure === screen.list) {
      held.push(route);
      return;
    }
    return procedure in answers
      ? route.fulfill(rpc(answers[procedure]))
      : route.abort("internetdisconnected");
  });
  await page.clock.setFixedTime(NOW);
  await page.goto(screen.path);
  await expectReflowFont(page, font);
  return {
    release: async () => {
      await expect.poll(() => held.length).toBeGreaterThan(0);
      await Promise.all(
        held.map((route) => route.fulfill(rpc(answers[screen.list])))
      );
    },
  };
}

/** The words of the row names that take two lines, the lines of each phone and the x where each name starts. */
function readRows(page: Page, selector: string) {
  return page.locator(selector).evaluateAll((rows) => {
    const rectsOf = (node: Node, start: number, end: number) => {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      return [...range.getClientRects()];
    };
    const brokenWords = (node: Node) =>
      [...(node.textContent ?? "").matchAll(/\S+/g)]
        .filter(
          (word) =>
            rectsOf(node, word.index, word.index + word[0].length).length > 1
        )
        .map((word) => word[0]);
    const linesOf = (node: Node) =>
      new Set(
        rectsOf(node, 0, node.childNodes.length).map((rect) =>
          Math.round(rect.top)
        )
      ).size;
    return rows.map((row) => {
      const name = row.querySelector("span > span.sr-only")?.parentElement;
      const phone = row.querySelector(
        '[id^="customer-support-"]'
      )?.firstElementChild;
      return {
        broken: [...(name?.childNodes ?? [])]
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .flatMap(brokenWords),
        nameX: name?.getBoundingClientRect().left ?? Number.NaN,
        phoneLines: phone ? linesOf(phone) : null,
      };
    });
  });
}

const ROW_MENU_NAME = /^Mais ações para /;

/** Archives the first row and waits for the note that says it is running. */
async function showRowNote(page: Page, selector: string) {
  await page
    .locator(selector)
    .first()
    .getByRole("button", { name: ROW_MENU_NAME })
    .click();
  await page.getByRole("menuitem", { name: "Arquivar" }).click();
  const note = page.locator(selector).first().getByText("Arquivando…");
  await expect(note).toBeVisible();
  return note;
}

async function expectNoteUnderName(page: Page, screen: Screen) {
  const note = await showRowNote(page, screen.row);
  const [first] = await readRows(page, screen.row);
  const noteX = await note.evaluate(
    (element) => element.getBoundingClientRect().left
  );
  expect(
    Math.abs(noteX - (first?.nameX ?? Number.NaN)),
    `${screen.path}: a nota começa no x do nome`
  ).toBeLessThanOrEqual(1);
}

const NARROW = [
  { customers: [...CUSTOMERS, LONG_WORD], font: 20, width: 320 },
  { customers: CUSTOMERS, font: 24, width: 320 },
  { customers: CUSTOMERS, font: 24, width: 360 },
];
const WIDE = [
  { font: 16, width: 320 },
  { font: 16, width: 360 },
  { font: 20, width: 360 },
];

for (const { customers, font, width } of NARROW) {
  reflowTest(
    `a ${width} px com letra de ${font} px Clientes fica sem o círculo, com o nome inteiro, o telefone numa linha e a nota sob o nome`,
    async ({ page }) => {
      const screen = SCREENS.customers;
      await openScreen(page, screen, { customers, font, width });
      await expect(page.locator(screen.row)).toHaveCount(customers.length);
      const rows = await readRows(page, screen.row);
      expect(rows.flatMap((row) => row.broken)).toEqual([]);
      expect(rows.map((row) => row.phoneLines)).toEqual(customers.map(() => 1));
      const circles = page.locator(`${screen.row} [data-row-initials]`);
      await expect(circles).toHaveCount(customers.length);
      await expect(circles.filter({ visible: true })).toHaveCount(0);
      await expectNoteUnderName(page, screen);
    }
  );

  reflowTest(
    `a ${width} px com letra de ${font} px Produtos fica sem o círculo, com o nome inteiro e a nota sob o nome`,
    async ({ page }) => {
      const screen = SCREENS.products;
      await openScreen(page, screen, { font, width });
      await expect(page.locator(screen.row)).toHaveCount(screen.rows);
      const circle = page.locator(`${screen.row} [data-row-initials]`);
      await expect(circle).toHaveCount(1);
      await expect(circle).toBeHidden();
      const rows = await readRows(page, screen.row);
      expect(rows.flatMap((row) => row.broken)).toEqual([]);
      await expectNoteUnderName(page, screen);
    }
  );
}

for (const { font, width } of WIDE) {
  for (const screen of Object.values(SCREENS)) {
    reflowTest(
      `a ${width} px com letra de ${font} px ${screen.path} mantém o círculo e a nota sob o nome`,
      async ({ page }) => {
        await openScreen(page, screen, { font, width });
        await expect(page.locator(screen.row)).toHaveCount(screen.rows);
        const circles = page.locator(`${screen.row} [data-row-initials]`);
        await expect(circles).toHaveCount(screen.rows);
        await expect(circles.filter({ visible: true })).toHaveCount(
          screen.rows
        );
        await expectNoteUnderName(page, screen);
      }
    );
  }
}

// inside the list's frame: the skeleton of a page still loading its code has the same rows, before the list is asked
const SKELETON_ROW = '[data-list-block] [data-slot="row-skeleton"]';
const SKELETON_CIRCLE = `${SKELETON_ROW} > .rounded-full`;
const SKELETON_PHOTO = `${SKELETON_ROW} > .rounded-md`;

/** Where the text of the first skeleton row starts. */
function skeletonTextX(page: Page) {
  return page
    .locator(`${SKELETON_ROW} > .grid`)
    .first()
    .evaluate((element) => element.getBoundingClientRect().left);
}

for (const { font, width, shown } of [
  { font: 20, shown: false, width: 320 },
  { font: 16, shown: true, width: 360 },
]) {
  for (const screen of Object.values(SCREENS)) {
    reflowTest(
      `a ${width} px com letra de ${font} px o esqueleto de ${screen.path} ${shown ? "desenha" : "não desenha"} o círculo e o texto não anda quando a lista chega`,
      async ({ page }) => {
        const { release } = await openScreen(page, screen, {
          font,
          holdList: true,
          width,
        });
        const circles = page.locator(SKELETON_CIRCLE);
        await expect(circles.first()).toBeAttached();
        await expect(circles.first()).toBeVisible({ visible: shown });
        const before = await skeletonTextX(page);
        await release();
        await expect(page.locator(screen.row)).toHaveCount(screen.rows);
        const [first] = await readRows(page, screen.row);
        expect(
          Math.abs(before - (first?.nameX ?? Number.NaN))
        ).toBeLessThanOrEqual(1);
      }
    );
  }
}

reflowTest(
  "a 320 px com letra de 20 px o esqueleto de Produtos com miniaturas mantém a marca da foto",
  async ({ page }) => {
    await openScreen(page, SCREENS.products, {
      font: 20,
      holdList: true,
      thumbs: true,
      width: 320,
    });
    await expect(page.locator(SKELETON_PHOTO).first()).toBeVisible();
  }
);
