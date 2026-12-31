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

const NAMES = ["Camiseta básica", "Caneca esmaltada", "Vela aromática"];
const PRODUCTS = NAMES.map((name, index) => ({
  archivedAt: null,
  categoryId: null,
  coverAssetId: null,
  createdAt: STAMP,
  deletedAt: null,
  description: null,
  id: id(21 + index),
  name,
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: STAMP,
  variants: [{ listPrice: "59.90", sku: null, values: [] }],
  version: 1,
}));
const CUSTOMERS = NAMES.map((_, index) => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: STAMP,
  email: null,
  id: id(61 + index),
  name: `Cliente ${index + 1}`,
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: STAMP,
  version: 1,
}));

const rpc = (json: unknown) => ({
  body: JSON.stringify({ json, meta: [] }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
});

const SCREENS = {
  customers: {
    list: "customer/list",
    path: "/customers",
    row: "li[data-customer-id]",
  },
  products: {
    list: "product/list",
    path: "/products",
    row: "li[data-product-id]",
  },
} as const;

type Screen = (typeof SCREENS)[keyof typeof SCREENS];

const SKELETON_ROW = '[data-list-block] [data-slot="row-skeleton"]';
const SKELETON_MARK = `${SKELETON_ROW} > [data-slot="skeleton"]`;

/** The list is held so the skeleton stays; an archive is never answered so the row keeps its "Arquivando…" note. */
async function openScreen(
  page: Page,
  screen: Screen,
  { font, thumbs, width }: { font: number; thumbs: boolean; width: number }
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
    "customer/list": { customers: CUSTOMERS },
    "organization/listMine": {
      mediaThumbs: thumbs,
      organizations: [ORGANIZATION],
    },
    "product/list": { products: PRODUCTS },
  };
  await page.route("**/rpc/**", (route) => {
    const procedure = new URL(route.request().url()).pathname.replace(
      "/rpc/",
      ""
    );
    if (procedure.endsWith("/archive")) {
      return;
    }
    if (procedure === screen.list) {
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
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await expect(page.locator(SKELETON_ROW)).toHaveCount(3);
  return {
    release: async () => {
      await Promise.all(
        held.map((route) => route.fulfill(rpc(answers[screen.list])))
      );
      await expect(page.locator(screen.row)).toHaveCount(3);
    },
  };
}

interface Line {
  /** Vertical center, so a bar of 16 px compares with the line of text it stands for. */
  middle: number;
  x: number;
}

function readLines(page: Page, selector: string) {
  return page.locator(selector).evaluateAll((rows) =>
    rows.map((row) => {
      const lineOf = (element: Element | null | undefined) => {
        const rect = element?.getBoundingClientRect();
        return {
          middle: rect ? rect.top + rect.height / 2 : Number.NaN,
          x: rect?.left ?? Number.NaN,
        };
      };
      const ghost = row.matches('[data-slot="row-skeleton"]');
      const bars = row.querySelectorAll(
        ':scope > .grid > [data-slot="skeleton"]'
      );
      const name = ghost
        ? bars[0]
        : row.querySelector("span > span.sr-only")?.parentElement;
      const support = ghost ? bars[1] : row.querySelector('[id*="-support-"]');
      // the skeleton row sits inside the padded box that stands for the `li`
      const box = ghost ? row.parentElement : row;
      return {
        height: box?.getBoundingClientRect().height ?? Number.NaN,
        name: lineOf(name),
        support: lineOf(support),
      };
    })
  );
}

function expectSamePlace(
  before: Line | undefined,
  after: Line | undefined,
  what: string
) {
  expect(
    Math.abs((before?.x ?? Number.NaN) - (after?.x ?? Number.NaN)),
    `${what}: x`
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs((before?.middle ?? Number.NaN) - (after?.middle ?? Number.NaN)),
    `${what}: altura na tela`
  ).toBeLessThanOrEqual(1);
}

function shapeOf(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        height: rect.height,
        radius: getComputedStyle(element).borderTopLeftRadius,
        width: rect.width,
        x: rect.left,
        y: rect.top,
      };
    });
}

type Shape = Awaited<ReturnType<typeof shapeOf>>;

function expectSameFrame(frame: Shape, picture: Shape) {
  expect(frame.width).toBe(40);
  expect(frame.height).toBe(40);
  expect(frame.radius).toBe(picture.radius);
  expect(Math.abs(frame.x - picture.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(frame.y - picture.y)).toBeLessThanOrEqual(1);
}

/** Every row, so a skeleton row of another height shows in the ones below it. */
function expectSameRows(
  ghost: Awaited<ReturnType<typeof readLines>>,
  rows: Awaited<ReturnType<typeof readLines>>
) {
  expect(rows).toHaveLength(ghost.length);
  rows.forEach((row, index) => {
    const before = ghost[index];
    expectSamePlace(before?.name, row.name, `nome ${index + 1}`);
    expectSamePlace(before?.support, row.support, `apoio ${index + 1}`);
    expect(
      Math.abs((before?.height ?? Number.NaN) - row.height),
      `altura da linha ${index + 1}`
    ).toBeLessThanOrEqual(1);
  });
}

const ROW_MENU_NAME = /^Mais ações para /;

async function archiveFirstRowAndReadNoteX(page: Page, selector: string) {
  const first = page.locator(selector).first();
  await first.getByRole("button", { name: ROW_MENU_NAME }).click();
  await page.getByRole("menuitem", { name: "Arquivar" }).click();
  const note = first.getByText("Arquivando…");
  await expect(note).toBeVisible();
  return note.evaluate((element) => element.getBoundingClientRect().left);
}

// 17.5 rem of the browser font: 350 px at 20 px and 420 px at 24 px; one pixel under it is the other side
const EDGE_WIDTHS = [
  { font: 20, shown: false, width: 349 },
  { font: 20, shown: true, width: 350 },
  { font: 24, shown: false, width: 419 },
  { font: 24, shown: true, width: 420 },
];

for (const { font, shown, width } of EDGE_WIDTHS) {
  for (const screen of Object.values(SCREENS)) {
    reflowTest(
      `a ${width} px com letra de ${font} px o círculo de ${screen.path} ${shown ? "aparece" : "some"} no esqueleto, na linha e no recuo da nota`,
      async ({ page }) => {
        const { release } = await openScreen(page, screen, {
          font,
          thumbs: false,
          width,
        });
        await expect(page.locator(SKELETON_MARK)).toHaveCount(3);
        await expect(
          page.locator(SKELETON_MARK).filter({ visible: true })
        ).toHaveCount(shown ? 3 : 0);
        const ghost = await readLines(page, SKELETON_ROW);
        await release();
        const initials = page.locator(`${screen.row} [data-row-initials]`);
        await expect(initials).toHaveCount(3);
        await expect(initials.filter({ visible: true })).toHaveCount(
          shown ? 3 : 0
        );
        const [first] = await readLines(page, screen.row);
        const nameX = first?.name.x ?? Number.NaN;
        expect(
          Math.abs((ghost[0]?.name.x ?? Number.NaN) - nameX),
          "o nome no esqueleto e na linha"
        ).toBeLessThanOrEqual(1);
        expect(
          Math.abs(
            (await archiveFirstRowAndReadNoteX(page, screen.row)) - nameX
          ),
          "a nota começa no x do nome"
        ).toBeLessThanOrEqual(1);
      }
    );
  }

  reflowTest(
    `a ${width} px com letra de ${font} px Produtos com miniaturas mantém o quadro e a foto, e o texto não muda de lugar`,
    async ({ page }) => {
      const screen = SCREENS.products;
      const { release } = await openScreen(page, screen, {
        font,
        thumbs: true,
        width,
      });
      await expect(
        page.locator(SKELETON_MARK).filter({ visible: true })
      ).toHaveCount(3);
      const frame = await shapeOf(page, SKELETON_MARK);
      const ghost = await readLines(page, SKELETON_ROW);
      await release();
      await expect(
        page.locator(`${screen.row} [data-thumbnail]`).filter({ visible: true })
      ).toHaveCount(3);
      const picture = await shapeOf(page, `${screen.row} [data-thumbnail]`);
      expectSameFrame(frame, picture);
      expectSameRows(ghost, await readLines(page, screen.row));
    }
  );
}

for (const width of [360, 1280]) {
  reflowTest(
    `a ${width} px com miniaturas o quadro do esqueleto de Produtos é o da miniatura e o texto não muda de lugar`,
    async ({ page }) => {
      const screen = SCREENS.products;
      const { release } = await openScreen(page, screen, {
        font: 16,
        thumbs: true,
        width,
      });
      const frame = await shapeOf(page, SKELETON_MARK);
      const ghost = await readLines(page, SKELETON_ROW);
      await release();
      const picture = await shapeOf(page, `${screen.row} [data-thumbnail]`);
      expectSameFrame(frame, picture);
      expectSameRows(ghost, await readLines(page, screen.row));
    }
  );
}
